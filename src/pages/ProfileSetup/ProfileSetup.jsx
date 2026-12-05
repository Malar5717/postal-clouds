import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useUser } from "@clerk/clerk-react";

import AuthCloseButton from "../../components/AuthCloseButton/AuthCloseButton";
import { useSupabase } from "../../lib/SupabaseProvider";
import { PROFILE_READY_EVENT } from "../../lib/useEnsureProfile";
import { clearReturnTo, readReturnTo } from "../../lib/returnTo";
import "./ProfileSetup.css";

/* Delay after the last keystroke before the form writes itself to the row.
   Kept short: leaving the page flushes the pending write, but a small window
   makes a hard page close lose less. */
const AUTOSAVE_MS = 500;

/* Trim on write, not on every keystroke: the stored value and the "saved"
   snapshot are both normalized, so a trailing space never keeps the form
   looking dirty. */
function normalizeProfile(displayName, bio) {
  return { displayName: displayName.trim(), bio: bio.trim() };
}

function sameProfile(a, b) {
  return a.displayName === b.displayName && a.bio === b.bio;
}

/* Create or edit the public.users profile for the signed-in Clerk user.
   The profile is optional: this page is reached automatically after sign-up,
   or from the user logo later. Closing it always goes to /home.

   Edits autosave to the row (debounced, one write at a time); the save button
   still writes immediately and then leaves the page. */
function ProfileSetup() {
  const { isLoaded, user } = useUser();
  const supabase = useSupabase();
  const navigate = useNavigate();

  const [status, setStatus] = useState("loading");
  const [profileExists, setProfileExists] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [savedProfile, setSavedProfile] = useState({
    displayName: "",
    bio: "",
  });
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [autosave, setAutosave] = useState({ state: "idle", error: "" });
  const [reloadKey, setReloadKey] = useState(0);

  /* The row's existence is checked and updated inside the async writer, so it
     lives in a ref as well as state (the heading still re-renders on insert). */
  const profileExistsRef = useRef(false);
  /* True when this visit started without a row; it keeps the post-sign-up
     return destination even after autosave creates the row. */
  const arrivedNewRef = useRef(false);
  const savedProfileRef = useRef({ displayName: "", bio: "" });
  const latestValuesRef = useRef({ displayName: "", bio: "" });
  const autosaveTimerRef = useRef(null);
  const saveChainRef = useRef(Promise.resolve());
  const flushRef = useRef(null);

  const userId = user?.id ?? null;
  const username = user?.username ?? null;

  useEffect(() => {
    if (!isLoaded || !userId || !supabase) return;

    let cancelled = false;

    async function loadProfile() {
      const { data, error } = await supabase
        .from("users")
        .select("display_name, bio")
        .eq("id", userId)
        .maybeSingle();

      if (cancelled) return;

      if (error) {
        setLoadError(error.message);
        setStatus("error");
        return;
      }

      const nextDisplayName = data?.display_name ?? "";
      const nextBio = data?.bio ?? "";
      const snapshot = normalizeProfile(nextDisplayName, nextBio);

      profileExistsRef.current = Boolean(data);
      arrivedNewRef.current = !data;
      savedProfileRef.current = snapshot;

      setLoadError("");
      setProfileExists(Boolean(data));
      setDisplayName(nextDisplayName);
      setBio(nextBio);
      setSavedProfile(snapshot);
      setStatus("ready");
    }

    loadProfile();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, userId, supabase, reloadKey]);

  /* Flushes read the newest text through this ref without re-subscribing. */
  useEffect(() => {
    latestValuesRef.current = { displayName, bio };
  }, [displayName, bio]);

  function retryLoad() {
    setStatus("loading");
    setLoadError("");
    setReloadKey((key) => key + 1);
  }

  const hasUnsavedChanges =
    status === "ready" &&
    !sameProfile(normalizeProfile(displayName, bio), savedProfile);

  function destinationAfterSave() {
    return arrivedNewRef.current ? readReturnTo() ?? "/home" : "/home";
  }

  /* One DB write from the newest values. Inserting the first row needs Clerk's
     username; later edits only update. */
  const runWrite = useCallback(async () => {
    if (!userId || !supabase) return { ok: false, skipped: true };

    const snapshot = normalizeProfile(
      latestValuesRef.current.displayName,
      latestValuesRef.current.bio,
    );
    const values = {
      display_name: snapshot.displayName || null,
      bio: snapshot.bio || null,
    };

    const inserting = !profileExistsRef.current;

    if (inserting && !username) return { ok: false, reason: "no-username" };

    let result = inserting
      ? await supabase.from("users").insert({ id: userId, username, ...values })
      : await supabase.from("users").update(values).eq("id", userId);

    /* Another tab (or an automatic insert) may have claimed the row first. */
    if (inserting && result.error?.code === "23505") {
      result = await supabase.from("users").update(values).eq("id", userId);

      if (!result.error) {
        profileExistsRef.current = true;
        setProfileExists(true);
      }
    }

    if (result.error) return { ok: false, error: result.error };

    if (!profileExistsRef.current) {
      profileExistsRef.current = true;
      setProfileExists(true);
      window.dispatchEvent(new Event(PROFILE_READY_EVENT));
    }

    savedProfileRef.current = snapshot;
    setSavedProfile(snapshot);

    return { ok: true };
  }, [userId, supabase, username]);

  /* Queue every write behind the previous one so an older request can never
     land after a newer one. `then(run, run)` keeps the chain alive after a
     failure. */
  const enqueueWrite = useCallback(() => {
    const task = saveChainRef.current.then(runWrite, runWrite);
    saveChainRef.current = task.catch(() => {});
    return task;
  }, [runWrite]);

  const reportAutosave = useCallback((result) => {
    if (result.ok) {
      setAutosave({ state: "saved", error: "" });
      return;
    }

    /* Without a username the save button explains the problem; do not nag on
       every pause. */
    if (result.reason === "no-username") return;

    setAutosave({
      state: "error",
      error: result.error?.message || "Could not save your profile.",
    });
  }, []);

  /* Save now and cancel the pending debounce. Compares refs, not render
     state, so a completed manual save does not trigger a duplicate write. */
  const flushAutosave = useCallback(() => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }

    const snapshot = normalizeProfile(
      latestValuesRef.current.displayName,
      latestValuesRef.current.bio,
    );

    if (sameProfile(snapshot, savedProfileRef.current)) return Promise.resolve();
    if (!profileExistsRef.current && !username) return Promise.resolve();

    return enqueueWrite().then(reportAutosave, () =>
      setAutosave({ state: "error", error: "Could not save your profile." }),
    );
  }, [username, enqueueWrite, reportAutosave]);

  useEffect(() => {
    flushRef.current = flushAutosave;
  }, [flushAutosave]);

  /* Best-effort flush when the page unmounts. */
  useEffect(() => () => flushRef.current?.(), []);

  /* Debounced autosave once the form is ready and differs from the row. */
  useEffect(() => {
    if (status !== "ready" || !hasUnsavedChanges) return;
    if (!userId || !supabase) return;
    if (!profileExistsRef.current && !username) return;

    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;

      setAutosave({ state: "saving", error: "" });
      enqueueWrite().then(reportAutosave, () =>
        setAutosave({
          state: "error",
          error: "Could not save your profile.",
        }),
      );
    }, AUTOSAVE_MS);

    return () => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [
    status,
    hasUnsavedChanges,
    displayName,
    bio,
    userId,
    supabase,
    username,
    enqueueWrite,
    reportAutosave,
  ]);

  /* Best-effort flush when the tab is hidden or unloaded. */
  useEffect(() => {
    function handlePageHide() {
      flushRef.current?.();
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") flushRef.current?.();
    }

    window.addEventListener("pagehide", handlePageHide);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  /* Immediate write used by the save button and the leave prompt. */
  async function commitProfile() {
    if (saving) return false;

    if (!profileExistsRef.current && !username) {
      setSaveError(
        "Your Clerk account does not have a username. Add one in your account settings and try again.",
      );
      return false;
    }

    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }

    setSaving(true);
    setSaveError("");

    const result = await enqueueWrite();

    setSaving(false);

    if (!result.ok) {
      setSaveError(
        result.error?.code === "23505"
          ? "That username is already taken."
          : result.error?.message || "Could not save your profile.",
      );
      return false;
    }

    return true;
  }

  async function saveProfile(event) {
    event.preventDefault();

    if (!(await commitProfile())) return;

    clearReturnTo();
    navigate(destinationAfterSave(), { replace: true });
  }

  function requestClose() {
    /* The debounce may still be pending; write it before leaving. There is no
       leave prompt because autosave means the form is normally already saved. */
    flushAutosave().then(() => {
      clearReturnTo();
      navigate("/home", { replace: true });
    });
  }

  let autosaveLabel = "";

  if (autosave.state === "saving") {
    autosaveLabel = "saving…";
  } else if (!hasUnsavedChanges && autosave.state === "saved") {
    autosaveLabel = "auto-saved";
  }

  if (!isLoaded) return null;
  if (!user) return null;

  return (
    <main className="profile-setup">
      <AuthCloseButton onClose={requestClose} />

      <section className="profile-setup__card">
        {status === "loading" && (
          <p className="profile-setup__message">loading...</p>
        )}

        {status === "error" && (
          <>
            <h1>profile unavailable</h1>
            <p className="profile-setup__error" role="alert">
              {loadError || "Could not load your profile."}
            </p>
            <button type="button" onClick={retryLoad}>
              try again
            </button>
          </>
        )}

        {status === "ready" && (
          <>
            <h1>{profileExists ? "your profile" : "set up your profile"}</h1>
            <p className="profile-setup__username">
              @{username ?? "no username"}
            </p>

            <form className="profile-setup__form" onSubmit={saveProfile}>
              <label>
                display name
                <input
                  type="text"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                />
              </label>

              <label>
                bio
                <textarea
                  rows={4}
                  value={bio}
                  onChange={(event) => setBio(event.target.value)}
                />
              </label>

              {saveError && (
                <p className="profile-setup__error" role="alert">
                  {saveError}
                </p>
              )}

              <button type="submit" disabled={saving}>
                {saving ? "saving..." : "save"}
              </button>

              <p
                className={
                  autosave.state === "error"
                    ? "profile-setup__status profile-setup__status--error"
                    : "profile-setup__status"
                }
                role="status"
                aria-live="polite"
              >
                {autosave.state === "error" ? autosave.error : autosaveLabel}
              </p>
            </form>
          </>
        )}
      </section>
    </main>
  );
}

export default ProfileSetup;
