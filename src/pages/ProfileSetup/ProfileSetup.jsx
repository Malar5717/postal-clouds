import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useUser } from "@clerk/clerk-react";

import AuthCloseButton from "../../components/AuthCloseButton/AuthCloseButton";
import PostalMap from "../../components/PostalMap/PostalMap";
import { useSupabase } from "../../lib/SupabaseProvider";
import { deleteSignatureByToken } from "../../lib/cloudinary";
import { PROFILE_READY_EVENT, shouldSkipInsert } from "../../lib/profileState";
import { clearReturnTo, readReturnTo } from "../../lib/returnTo";
import clerkErrorMessage from "../Auth/clerkErrorMessage";
import "./ProfileSetup.css";

/* Delay after the last keystroke before the form writes itself to the row.
   Kept short: leaving the page flushes the pending write, but a small window
   makes a hard page close lose less. */
const AUTOSAVE_MS = 500;
const BIO_MAX_LENGTH = 80;

/* The bio is a single line: Enter is blocked in the textarea and any newlines
   from a paste (or an older stored value) are removed before state/save. */
function sanitizeBio(value) {
  return value.replace(/[\r\n]/g, "");
}

/* Trim on write, not on every keystroke: the stored value and the "saved"
   snapshot are both normalized, so a trailing space never keeps the form
   looking dirty. Map coordinates are already snapped pixel centres. */
function normalizeProfile(displayName, bio, mapX, mapY) {
  return {
    displayName: displayName.trim(),
    bio: sanitizeBio(bio).trim().slice(0, BIO_MAX_LENGTH),
    mapX: mapX ?? null,
    mapY: mapY ?? null,
  };
}

function sameProfile(a, b) {
  return (
    a.displayName === b.displayName &&
    a.bio === b.bio &&
    a.mapX === b.mapX &&
    a.mapY === b.mapY
  );
}

/* Both unique constraints in public.users can raise 23505. The map index is
   named users_map_point_uidx, so it is distinguishable from the username one. */
function profileErrorMessage(error) {
  if (error?.code === "23505") {
    return error.message?.includes("map_point")
      ? "Someone already lives on that spot. Pick another."
      : "That username is already taken.";
  }

  return error.message || "Could not save your profile.";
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
  const [mapPoint, setMapPoint] = useState(null);
  const [occupants, setOccupants] = useState([]);
  const [savedProfile, setSavedProfile] = useState({
    displayName: "",
    bio: "",
    mapX: null,
    mapY: null,
  });
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [autosave, setAutosave] = useState({ state: "idle", error: "" });
  const [reloadKey, setReloadKey] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  /* The row's existence is checked and updated inside the async writer, so it
     lives in a ref as well as state (the heading still re-renders on insert). */
  const profileExistsRef = useRef(false);
  /* True when this visit started incomplete (no row, or a row with no map);
     it keeps the post-auth return destination until setup is completed. */
  const arrivedNewRef = useRef(false);
  const savedProfileRef = useRef({
    displayName: "",
    bio: "",
    mapX: null,
    mapY: null,
  });
  const latestValuesRef = useRef({
    displayName: "",
    bio: "",
    mapX: null,
    mapY: null,
  });
  const autosaveTimerRef = useRef(null);
  const saveChainRef = useRef(Promise.resolve());
  const flushRef = useRef(null);
  /* Autosave only ever updates an existing row. The first row is created on
     the explicit save (setup completion), never in the background, so closing
     the page early leaves no Supabase profile behind. */
  const insertArmedRef = useRef(false);

  const userId = user?.id ?? null;
  const username = user?.username ?? null;
  const mapX = mapPoint?.x ?? null;
  const mapY = mapPoint?.y ?? null;

  useEffect(() => {
    if (!isLoaded || !userId || !supabase) return;

    let cancelled = false;

    async function loadProfile() {
      const { data, error } = await supabase
        .from("users")
        .select("display_name, bio, map_x, map_y")
        .eq("id", userId)
        .maybeSingle();

      if (cancelled) return;

      if (error) {
        setLoadError(error.message);
        setStatus("error");
        return;
      }

      const nextDisplayName = data?.display_name ?? "";
      const nextBio = sanitizeBio(data?.bio ?? "").slice(0, BIO_MAX_LENGTH);
      const nextMapX = data?.map_x ?? null;
      const nextMapY = data?.map_y ?? null;
      const nextMapPoint =
        nextMapX != null && nextMapY != null
          ? { x: nextMapX, y: nextMapY }
          : null;
      const snapshot = normalizeProfile(
        nextDisplayName,
        nextBio,
        nextMapX,
        nextMapY,
      );

      profileExistsRef.current = Boolean(data);
      arrivedNewRef.current = !data || nextMapPoint === null;
      savedProfileRef.current = snapshot;

      setLoadError("");
      setProfileExists(Boolean(data));
      setDisplayName(nextDisplayName);
      setBio(nextBio);
      setMapPoint(nextMapPoint);
      setSavedProfile(snapshot);
      setStatus("ready");
    }

    loadProfile();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, userId, supabase, reloadKey]);

  /* Everyone else's saved position, for the map's red dots. Public by the
     existing "Authenticated users can view profiles" select policy. The
     signed-in user is filtered out because their own point is the pin. */
  useEffect(() => {
    if (!isLoaded || !userId || !supabase) return undefined;

    let cancelled = false;

    async function loadOccupants() {
      const { data, error } = await supabase
        .from("users")
        .select("id, username, map_x, map_y")
        .not("map_x", "is", null)
        .not("map_y", "is", null);

      if (cancelled || error) return;

      setOccupants(
        (data ?? [])
          .filter((row) => row.id !== userId)
          .map((row) => ({
            id: row.id,
            username: row.username,
            x: row.map_x,
            y: row.map_y,
          })),
      );
    }

    loadOccupants();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, userId, supabase]);

  /* Flushes read the newest text through this ref without re-subscribing. */
  useEffect(() => {
    latestValuesRef.current = { displayName, bio, mapX, mapY };
  }, [displayName, bio, mapX, mapY]);

  function retryLoad() {
    setStatus("loading");
    setLoadError("");
    setReloadKey((key) => key + 1);
  }

  const hasUnsavedChanges =
    status === "ready" &&
    !sameProfile(
      normalizeProfile(displayName, bio, mapX, mapY),
      savedProfile,
    );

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
      latestValuesRef.current.mapX,
      latestValuesRef.current.mapY,
    );
    const values = {
      display_name: snapshot.displayName || null,
      bio: snapshot.bio || null,
      map_x: snapshot.mapX,
      map_y: snapshot.mapY,
    };

    const inserting = !profileExistsRef.current;

    if (inserting && !username) return { ok: false, reason: "no-username" };

    /* A row is only born from a completed setup: explicit save plus a map
       location. Any other insert attempt (autosave, tab hide) is ignored. */
    if (
      shouldSkipInsert({
        inserting,
        armed: insertArmedRef.current,
        mapX: snapshot.mapX,
        mapY: snapshot.mapY,
      })
    ) {
      return { ok: false, reason: "incomplete" };
    }

    let result = inserting
      ? await supabase.from("users").insert({ id: userId, username, ...values })
      : await supabase.from("users").update(values).eq("id", userId);

    /* Another tab (or an automatic insert) may have claimed the username
       first. A map collision is a real failure, not a retry signal. */
    if (
      inserting &&
      result.error?.code === "23505" &&
      !result.error.message?.includes("map_point")
    ) {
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

    /* The save button explains these; autosave should not nag on every pause. */
    if (result.reason === "no-username" || result.reason === "incomplete") {
      return;
    }

    setAutosave({
      state: "error",
      error: profileErrorMessage(result.error),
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
      latestValuesRef.current.mapX,
      latestValuesRef.current.mapY,
    );

    if (sameProfile(snapshot, savedProfileRef.current)) return Promise.resolve();

    /* Nothing to update yet; creating the row is the save button's job. */
    if (!profileExistsRef.current) return Promise.resolve();

    return enqueueWrite().then(reportAutosave, () =>
      setAutosave({ state: "error", error: "Could not save your profile." }),
    );
  }, [enqueueWrite, reportAutosave]);

  useEffect(() => {
    flushRef.current = flushAutosave;
  }, [flushAutosave]);

  /* Best-effort flush when the page unmounts. */
  useEffect(() => () => flushRef.current?.(), []);

  /* Debounced autosave once the form is ready and differs from the row. */
  useEffect(() => {
    if (status !== "ready" || !hasUnsavedChanges) return;
    if (!userId || !supabase) return;
    /* Existing rows autosave; a first row waits for an explicit save. */
    if (!profileExistsRef.current) return;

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
    mapX,
    mapY,
    userId,
    supabase,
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

    const creating = !profileExistsRef.current;

    if (creating && !username) {
      setSaveError(
        "Your Clerk account does not have a username. Add one in your account settings and try again.",
      );
      return false;
    }

    /* Setup is not complete without a map location. Display name and bio stay
       optional, but the row is not created until a spot is chosen. */
    if (
      creating &&
      (latestValuesRef.current.mapX == null ||
        latestValuesRef.current.mapY == null)
    ) {
      setSaveError("Choose a spot on the map to finish setup.");
      return false;
    }

    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }

    insertArmedRef.current = creating;
    setSaving(true);
    setSaveError("");

    let result;

    try {
      result = await enqueueWrite();
    } finally {
      insertArmedRef.current = false;
      setSaving(false);
    }

    if (!result.ok) {
      setSaveError(
        result.reason === "no-username"
          ? "Your Clerk account does not have a username. Add one in your account settings and try again."
          : profileErrorMessage(result.error),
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

  /* Valid clicks arrive as a one-pin array; invalid clicks are marked on the
     canvas and never reach here. */
  function handleMapChange(nextPins) {
    setMapPoint(nextPins[0] ?? null);
    if (saveError) setSaveError("");
  }

  /* Closing skips setup: the Clerk account stays, but no profile row is
     created. An existing profile still flushes pending edits first. */
  function requestClose() {
    flushAutosave().then(() => {
      clearReturnTo();
      navigate("/home", { replace: true });
    });
  }

  /* Delete both halves of the account, following the deletion rules:

       drafts, scheduled letters, time capsules   -> deleted
       other sent letters                         -> kept, sender_id -> null
       letters received from others               -> kept, recipient_id -> null
       signatures of the deleted rows             -> deleted by token

     Only the deletable rows are removed explicitly; the profile row then lets
     the FKs detach the rest, so posted mail stays readable on the other side.
     Signatures of kept letters stay in Cloudinary, because those letters still
     show them. Clerk's user goes last, while the JWT is still valid. */
  async function deleteAccount() {
    if (deletePending) return;

    setDeletePending(true);
    setDeleteError("");

    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }

    try {
      let signatureTokens = [];

      if (supabase && userId) {
        /* Drafts, still-scheduled mail and every time capsule (scheduled or
           already delivered) share the server-side delete policy. */
        const deletable =
          "status.in.(DRAFT,SCHEDULED),delivery_type.eq.TIME_CAPSULED";

        const { data: signatureRows } = await supabase
          .from("letters")
          .select("signature_delete_token")
          .eq("sender_id", userId)
          .or(deletable)
          .not("signature_delete_token", "is", null);

        signatureTokens = [
          ...new Set(
            (signatureRows ?? [])
              .map((row) => row.signature_delete_token)
              .filter((token) => typeof token === "string" && token),
          ),
        ];

        const { error: lettersError } = await supabase
          .from("letters")
          .delete()
          .eq("sender_id", userId)
          .or(deletable);

        if (lettersError) throw lettersError;

        /* A silently blocked delete (missing policy/grant) would leave the
           profile row behind after the Clerk user is gone. Read the row first
           so "no row" (never finished setup) stays a success. */
        const { data: profileRow } = await supabase
          .from("users")
          .select("id")
          .eq("id", userId)
          .maybeSingle();

        const { data: deletedProfiles, error: profileError } = await supabase
          .from("users")
          .delete()
          .eq("id", userId)
          .select("id");

        if (profileError) throw profileError;

        if (profileRow && !deletedProfiles?.length) {
          throw new Error(
            "Your profile could not be removed. Please try again or contact support.",
          );
        }
      }

      /* Best effort, and after the account rows are gone: a Cloudinary
         failure must not leave the account half-deleted. */
      await Promise.allSettled(
        signatureTokens.map((token) => deleteSignatureByToken(token)),
      );

      await user.delete();
      clearReturnTo();
      navigate("/home", { replace: true });
    } catch (caught) {
      setDeleteError(
        clerkErrorMessage(caught, "Could not delete your account."),
      );
      setDeletePending(false);
    }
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
      <div className="profile-setup__stack">
        <section className="profile-setup__card">
          <span className="profile-setup__band" aria-hidden="true" />

          <AuthCloseButton
            onClose={requestClose}
            className="profile-setup__close"
          />

          <h1 className="profile-setup__pill">your postal account</h1>

          {status === "loading" && (
            <p className="profile-setup__message">...</p>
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
            <form
              id="profile-form"
              className="profile-setup__form"
              onSubmit={saveProfile}
            >
              <label className="profile-setup__field-group">
                <span className="profile-setup__field">
                  <span className="profile-setup__field-label">
                    DISPLAY NAME:
                  </span>
                  <input
                    type="text"
                    className="profile-setup__field-input"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                  />
                </span>
                <span className="profile-setup__hint">
                  name on your post box
                </span>
              </label>

              <label className="profile-setup__field-group">
                <span className="profile-setup__field">
                  <span className="profile-setup__field-label">
                    NOTE ABOUT YOU:
                  </span>
                  <input
                    type="text"
                    className="profile-setup__field-input"
                    maxLength={BIO_MAX_LENGTH}
                    value={bio}
                    onChange={(event) =>
                      setBio(
                        sanitizeBio(event.target.value).slice(
                          0,
                          BIO_MAX_LENGTH,
                        ),
                      )
                    }
                  />
                </span>
              </label>

              <div className="profile-setup__location">
                <span className="profile-setup__field-label">
                  YOUR LOCATION<span aria-hidden="true">*</span>:
                </span>

                <div className="profile-setup__map-frame">
                  <PostalMap
                    pins={mapPoint ? [mapPoint] : []}
                    maxPins={1}
                    occupants={occupants}
                    selfLabel={username ?? ""}
                    occupantLabels={false}
                    onChange={handleMapChange}
                  />
                </div>
                <p className="profile-setup__map-hint">click to select...</p>
              </div>

              <div className="profile-setup__actions">
                {saveError && (
                  <p className="profile-setup__error" role="alert">
                    {saveError}
                  </p>
                )}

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
              </div>
            </form>
          )}

          <span className="profile-setup__tear" aria-hidden="true" />
        </section>

        {/* Outside the card: account deletion on the left, the form's submit
            button on the right. */}
        {status === "ready" && (
          <div className="profile-setup__actions-row">
            <div className="profile-setup__danger">
              {deleteError && (
                <p className="profile-setup__error" role="alert">
                  {deleteError}
                </p>
              )}

              {confirmDelete ? (
                <p className="profile-setup__delete-prompt">
                  delete your account?{" "}
                  <button
                    type="button"
                    className="profile-setup__delete"
                    onClick={deleteAccount}
                    disabled={deletePending}
                  >
                    {deletePending ? "deleting…" : "yes"}
                  </button>
                  {" / "}
                  <button
                    type="button"
                    className="profile-setup__delete-cancel"
                    onClick={() => {
                      setDeleteError("");
                      setConfirmDelete(false);
                    }}
                    disabled={deletePending}
                  >
                    no
                  </button>
                </p>
              ) : (
                <button
                  type="button"
                  className="profile-setup__delete"
                  onClick={() => {
                    setDeleteError("");
                    setConfirmDelete(true);
                  }}
                >
                  delete account
                </button>
              )}
            </div>

            <button
              type="submit"
              form="profile-form"
              className="profile-setup__save"
              disabled={saving}
            >
              {saving ? "saving..." : profileExists ? "save" : "create"}{" "}
              <span aria-hidden="true">→</span>
            </button>
          </div>
        )}
      </div>
    </main>
  );
}

export default ProfileSetup;
