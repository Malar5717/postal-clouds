import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";

import { useSupabase } from "../../lib/SupabaseProvider";
import { PROFILE_READY_EVENT } from "../../lib/profileState";
import useLeaveGuard from "../ComposeLetter/useLeaveGuard";
import LeaveConfirm from "./LeaveConfirm";
import HomeButton from "../../components/HomeButton/HomeButton";
import TimeCapsuleDate from "./TimeCapsuleDate";
import {
  clearPostDetails,
  defaultCapsuleDate,
  readPostDetails,
  writePostDetails,
} from "./postDraftDetails";
import "./Post.css";

/* Placeholder slots for the stamp row. Stamps are decorative for now;
   delivery selection is local only until the posting flow is wired. */
const STAMP_SLOTS = ["stamp-1", "stamp-2", "stamp-3", "stamp-4", "stamp-5"];
const DELIVERY_OPTIONS = ["REGULAR", "EXPRESS", "TIME CAPSULED"];

/* The database enum uses underscores, while the buttons keep readable labels. */
const DELIVERY_ENUM = {
  REGULAR: "REGULAR",
  EXPRESS: "EXPRESS",
  "TIME CAPSULED": "TIME_CAPSULED",
};

/* How long a posted letter spends in transit before pg_cron delivers it. */
const DELIVERY_WINDOW_MS = {
  REGULAR: 2 * 24 * 60 * 60 * 1000,
  EXPRESS: 2 * 60 * 60 * 1000,
};

/* Seal stamping timings. After SET there is a short pause, then the wax drops
   for SEAL_DROP_MS and the page shudders when it lands. The land delay matches
   the impact frame of the CSS keyframes, so keep them in sync. The extra ring
   and spark burst are given time to finish before the drop class is removed. */
const SEAL_PAUSE_MS = 350;
const SEAL_DROP_MS = 900;
const SEAL_LAND_MS = 430;
const SEAL_SHAKE_MS = 420;

/* Eight sparks thrown outward when the wax lands, as unit offsets scaled by
   SPARK_DISTANCE. Kept in JS so the CSS only needs --tx/--ty. */
const SEAL_SPARKS = [
  [0, -1],
  [0.71, -0.71],
  [1, 0],
  [0.71, 0.71],
  [0, 1],
  [-0.71, 0.71],
  [-1, 0],
  [-0.71, -0.71],
];
const SPARK_DISTANCE = 62;

const CAPSULE_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function formatCapsuleDate({ day, month, year }) {
  return CAPSULE_DATE_FORMAT.format(new Date(year, month, day));
}

/* The wheel picks a local calendar day; the capsule unlocks at the start of
   that day. Converting through Date keeps the stored timestamptz consistent
   with the date the seal displays. */
function capsuleTimestamp({ day, month, year }) {
  return new Date(year, month, day, 0, 0, 0, 0);
}

/* Post preparation for a saved draft. A confirmed Browser Back leaves the
   letter in the drafts shelf, so the same useLeaveGuard sentinel that protects
   unsaved compose edits also protects the draft here. */
function Post() {
  const { draftId = null } = useParams();
  const { userId } = useAuth();
  const supabase = useSupabase();
  const navigate = useNavigate();
  const { leaveRequest, setLeaveRequest, cancelLeave, finishLeave } =
    useLeaveGuard({
      active: Boolean(draftId),
      exitTarget: "/post-office/drafts",
    });

  const [users, setUsers] = useState([]);
  const [usersStatus, setUsersStatus] = useState("loading");
  const [usersError, setUsersError] = useState("");
  const [query, setQuery] = useState("");
  const [recipientOpen, setRecipientOpen] = useState(false);
  const [selectedRecipientId, setSelectedRecipientId] = useState(null);
  const [savingRecipient, setSavingRecipient] = useState(false);
  const [recipientError, setRecipientError] = useState("");
  const [draftMissing, setDraftMissing] = useState(false);
  /* Delivery choice and capsule date have no safe column on the draft row, so
     they are restored from this tab's session storage. Read once, before the
     state initialisers below, keyed by draft id. */
  const [storedDetails] = useState(() => readPostDetails(draftId));
  const [deliveryType, setDeliveryType] = useState(
    storedDetails?.deliveryType ?? null,
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState("");
  const [usersReloadKey, setUsersReloadKey] = useState(0);
  /* A time capsule defaults to the same date next year, so the wheel always
     starts on a sensible, future day. A saved draft restores its own proposal. */
  const [capsuleDate, setCapsuleDate] = useState(
    storedDetails?.capsuleDate ?? defaultCapsuleDate,
  );
  /* Only a SET click freezes the date onto the seal. Changing the wheels
     afterwards leaves the stamp alone until SET is pressed again. */
  const [sealDate, setSealDate] = useState(storedDetails?.sealDate ?? null);
  /* Re-keying the seal remounts it so the drop animation can replay. The
     `sealDropping` flag keeps ordinary mounts (e.g. switching delivery back to
     TIME CAPSULED) static. */
  const [sealStampKey, setSealStampKey] = useState(0);
  const [sealDropping, setSealDropping] = useState(false);
  const [shaking, setShaking] = useState(false);
  const sealDropTimerRef = useRef(null);
  const sealDropEndRef = useRef(null);
  const shakeStartRef = useRef(null);
  const shakeEndRef = useRef(null);
  const searchRef = useRef(null);
  /* Set as soon as someone picks a recipient. The mount-time read of the
     saved recipient must never overwrite a newer choice that arrived while
     that read was still in flight. */
  const recipientChosenRef = useRef(false);

  useEffect(() => {
    if (!supabase) return undefined;

    let cancelled = false;

    async function loadUsers() {
      const { data, error } = await supabase
        .from("users")
        .select("id, username, display_name")
        .order("username", { ascending: true });

      if (cancelled) return;

      if (error) {
        setUsersError(error.message);
        setUsersStatus("error");
        return;
      }

      setUsers(data ?? []);
      setUsersStatus("ready");
    }

    loadUsers();

    return () => {
      cancelled = true;
    };
  }, [supabase, usersReloadKey]);

  /* The app may create this user's profile row just after the directory was
     loaded (it did not exist yet). Reload so the "YOU" entry appears without
     a manual refresh. */
  useEffect(() => {
    function handleProfileReady() {
      setUsersReloadKey((key) => key + 1);
    }

    window.addEventListener(PROFILE_READY_EVENT, handleProfileReady);

    return () =>
      window.removeEventListener(PROFILE_READY_EVENT, handleProfileReady);
  }, []);

  useEffect(() => {
    function handlePointerDown(event) {
      if (!searchRef.current?.contains(event.target)) {
        setRecipientOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);

    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  /* A pending stamp must not fire state updates after the page is gone. */
  useEffect(
    () => () => {
      clearTimeout(sealDropTimerRef.current);
      clearTimeout(sealDropEndRef.current);
      clearTimeout(shakeStartRef.current);
      clearTimeout(shakeEndRef.current);
    },
    [],
  );

  /* Mirror the local-only choices into session storage, so leaving /post and
     coming back (or reloading this tab) restores the delivery plan. The
     recipient is already persisted on the draft row itself. */
  useEffect(() => {
    writePostDetails(draftId, { deliveryType, capsuleDate, sealDate });
  }, [draftId, deliveryType, capsuleDate, sealDate]);

  /* Reopening a draft should show the recipient saved on the row. This is a
     read of the current DRAFT only; it never writes or changes status. */
  useEffect(() => {
    if (!draftId || !userId || !supabase) return undefined;

    let cancelled = false;

    async function loadRecipient() {
      const { data, error } = await supabase
        .from("letters")
        .select("recipient_id")
        .eq("id", draftId)
        .eq("sender_id", userId)
        .eq("status", "DRAFT")
        .maybeSingle();

      if (cancelled) return;

      /* The saved value is only the initial display. Once the person has
         chosen someone, this late response must not undo it. */
      if (recipientChosenRef.current) return;

      if (error) {
        setRecipientError(error.message);
        return;
      }

      setRecipientError("");

      /* A null row means this id is not an accessible DRAFT for this sender
         (deleted, reset, or a stale URL). Writing to it would update nothing
         and PostgREST would answer with PGRST116. */
      if (!data) {
        setDraftMissing(true);
        setSelectedRecipientId(null);
        return;
      }

      setDraftMissing(false);

      const savedRecipientId = data.recipient_id ?? null;
      setSelectedRecipientId(savedRecipientId);

      /* Reopening a letter addressed to yourself must also land on the only
         delivery choice that is valid for it. A restored choice wins over the
         inference, so the user's own pick is never overwritten. */
      if (savedRecipientId && savedRecipientId === userId) {
        setDeliveryType((current) => current ?? "TIME CAPSULED");
      }
    }

    loadRecipient();

    return () => {
      cancelled = true;
    };
  }, [draftId, userId, supabase]);

  const normalizedQuery = query.trim().toLowerCase();

  /* Sort in the client as well as querying by username, so the dropdown stays
     alphabetical regardless of the database's text collation. An empty input
     shows the complete directory, with the sender's own profile pinned first
     and marked "YOU". */
  const alphabetizedUsers = [...users].sort((a, b) =>
    (a.username ?? "").localeCompare(b.username ?? ""),
  );

  const selfUser = userId
    ? users.find((user) => user.id === userId) ?? null
    : null;

  const orderedUsers = selfUser
    ? [
        selfUser,
        ...alphabetizedUsers.filter((user) => user.id !== selfUser.id),
      ]
    : alphabetizedUsers;

  const filteredUsers = normalizedQuery
    ? orderedUsers.filter((user) => {
        const username = user.username?.toLowerCase() ?? "";
        const displayName = user.display_name?.toLowerCase() ?? "";

        return (
          username.includes(normalizedQuery) ||
          displayName.includes(normalizedQuery)
        );
      })
    : orderedUsers;

  const selectedRecipient = selectedRecipientId
    ? users.find((user) => user.id === selectedRecipientId) ?? null
    : null;

  /* Addressing your own profile only makes sense as a time capsule. */
  const isSelfRecipient = Boolean(userId) && selectedRecipientId === userId;
  const isDeliveryOptionDisabled = (option) =>
    isSelfRecipient && option !== "TIME CAPSULED";

  const selectedDisplayName = selectedRecipient?.display_name?.trim();
  const recipientLabel = selectedRecipient
    ? selectedDisplayName
      ? `${selectedDisplayName} (${selectedRecipient.username})`
      : selectedRecipient.username
    : "";

  const isTimeCapsule = deliveryType === "TIME CAPSULED";
  const sealLabel = sealDate ? formatCapsuleDate(sealDate) : "";

  /* The wheel is never open by itself: choosing TIME CAPSULED (or its little
     calendar button) opens it, and SET closes it again. */
  function chooseDelivery(option) {
    setDeliveryType(option);
    setPickerOpen(option === "TIME CAPSULED");
    setPostError("");
  }

  function openCapsulePicker() {
    setDeliveryType("TIME CAPSULED");
    setPickerOpen(true);
    setPostError("");
  }

  function confirmCapsuleDate() {
    const nextDate = capsuleDate;

    setPickerOpen(false);
    setPostError("");
    setShaking(false);
    setSealDropping(false);

    clearTimeout(sealDropTimerRef.current);
    clearTimeout(sealDropEndRef.current);
    clearTimeout(shakeStartRef.current);
    clearTimeout(shakeEndRef.current);

    /* Pause first, then let the wax fall and rattle the page on impact. The
       date only lands on the seal when the animation starts, so the pause
       reads as the stamp being lifted into place. */
    sealDropTimerRef.current = setTimeout(() => {
      setSealDate(nextDate);
      setSealStampKey((key) => key + 1);
      setSealDropping(true);

      sealDropEndRef.current = setTimeout(
        () => setSealDropping(false),
        SEAL_DROP_MS,
      );

      shakeStartRef.current = setTimeout(() => {
        setShaking(true);
        shakeEndRef.current = setTimeout(
          () => setShaking(false),
          SEAL_SHAKE_MS,
        );
      }, SEAL_LAND_MS);
    }, SEAL_PAUSE_MS);
  }

  /* Turns the draft into a posted letter. REGULAR and EXPRESS go straight to
     IN_TRANSIT with a deliver_at; TIME CAPSULED waits in SCHEDULED until
     scheduled_for. The pg_cron job is the only thing that writes DELIVERED.
     RLS lets the sender make only this DRAFT -> SCHEDULED/IN_TRANSIT move. */
  async function postLetter() {
    if (posting) return;

    if (!draftId) {
      setPostError("open a saved draft to post it");
      return;
    }

    if (draftMissing) {
      setPostError("this letter is no longer an editable draft");
      return;
    }

    if (!selectedRecipientId) {
      setPostError("choose a recipient first");
      return;
    }

    if (!deliveryType) {
      setPostError("choose a delivery option");
      return;
    }

    if (!userId || !supabase) {
      setPostError("could not post the letter");
      return;
    }

    const now = new Date();
    const update = {
      delivery_type: DELIVERY_ENUM[deliveryType],
      sent_at: now.toISOString(),
      status: deliveryType === "TIME CAPSULED" ? "SCHEDULED" : "IN_TRANSIT",
    };

    if (deliveryType === "TIME CAPSULED") {
      if (!sealDate) {
        setPostError("set a capsule date");
        return;
      }

      const unlockAt = capsuleTimestamp(sealDate);

      if (unlockAt.getTime() <= now.getTime()) {
        setPostError("choose a future capsule date");
        return;
      }

      update.scheduled_for = unlockAt.toISOString();
    } else {
      update.deliver_at = new Date(
        now.getTime() + DELIVERY_WINDOW_MS[deliveryType],
      ).toISOString();
    }

    setPosting(true);
    setPostError("");

    try {
      const { data, error } = await supabase
        .from("letters")
        .update(update)
        .eq("id", draftId)
        .eq("sender_id", userId)
        .eq("status", "DRAFT")
        .select("id")
        .maybeSingle();

      if (error) {
        setPostError(error.message);
        return;
      }

      if (!data) {
        setDraftMissing(true);
        setPostError("this letter is no longer an editable draft");
        return;
      }

      clearPostDetails(draftId);
      navigate("/post-office");
    } catch (error) {
      setPostError(error?.message || "could not post the letter");
    } finally {
      setPosting(false);
    }
  }

  /* Only recipient_id is written. The row keeps status = 'DRAFT' and the
     update is scoped to the signed-in sender's own draft. The display updates
     immediately; a failed write puts the previous selection back. */
  async function selectRecipient(user) {
    if (savingRecipient) return;

    if (!draftId) {
      setRecipientError("open a saved draft to address it");
      return;
    }

    if (!userId || !supabase) {
      setRecipientError("could not save the recipient");
      return;
    }

    if (draftMissing) {
      setRecipientError("this letter is no longer an editable draft");
      return;
    }

    const previousId = selectedRecipientId;
    const previousDeliveryType = deliveryType;
    const previousPickerOpen = pickerOpen;

    recipientChosenRef.current = true;
    setSavingRecipient(true);
    setRecipientError("");
    setPostError("");
    setSelectedRecipientId(user.id);

    /* Addressing yourself is the only case that auto-selects TIME CAPSULED.
       Leaving yourself hands the row back to the normal choices. */
    if (user.id === userId) {
      setDeliveryType("TIME CAPSULED");
      setPickerOpen(true);
    } else if (previousId === userId) {
      setDeliveryType(null);
      setPickerOpen(false);
    }

    try {
      /* `maybeSingle` avoids PostgREST's PGRST116 ("cannot coerce … to a
         single JSON object") when nothing matches; a null result means the
         draft is gone or not ours, which is reported as such below. */
      const { data, error } = await supabase
        .from("letters")
        .update({ recipient_id: user.id })
        .eq("id", draftId)
        .eq("sender_id", userId)
        .eq("status", "DRAFT")
        .select("id")
        .maybeSingle();

      if (error) {
        recipientChosenRef.current = Boolean(previousId);
        setSelectedRecipientId(previousId);
        setDeliveryType(previousDeliveryType);
        setPickerOpen(previousPickerOpen);
        setRecipientError(error.message);
        return;
      }

      if (!data) {
        recipientChosenRef.current = Boolean(previousId);
        setSelectedRecipientId(previousId);
        setDeliveryType(previousDeliveryType);
        setPickerOpen(previousPickerOpen);
        setDraftMissing(true);
        setRecipientError("this letter is no longer an editable draft");
        return;
      }

      /* Re-assert after the write so a slow initial read (already guarded
         above) can never leave the label blank. */
      setSelectedRecipientId(user.id);

      setQuery("");
      setRecipientOpen(false);
    } catch (error) {
      recipientChosenRef.current = Boolean(previousId);
      setSelectedRecipientId(previousId);
      setDeliveryType(previousDeliveryType);
      setPickerOpen(previousPickerOpen);
      setRecipientError(error?.message || "could not save the recipient");
    } finally {
      setSavingRecipient(false);
    }
  }

  /* SignedInLayout skips this page's home shortcut, so this route's own button
     sends the user through the same leave prompt that guards Browser Back. */
  function requestLeave() {
    if (!draftId) {
      navigate("/home");
      return;
    }

    setLeaveRequest({ kind: "route", to: "/home" });
  }

  return (
    <main className={`post${shaking ? " post--shake" : ""}`}>
      <HomeButton onClick={requestLeave} />

      <div className="post__recipient-search" ref={searchRef}>
        <input
          type="search"
          className="post__recipient-input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setRecipientOpen(true);
          }}
          onClick={() => setRecipientOpen(true)}
          onFocus={() => setRecipientOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setRecipientOpen(false);
          }}
          placeholder="search recipients"
          aria-label="Search recipients"
          aria-expanded={recipientOpen}
          aria-controls="post-recipient-list"
          autoComplete="off"
        />

        {recipientOpen && (
          <ul
            className="post__recipient-dropdown"
            id="post-recipient-list"
            aria-label="Users"
          >
            {recipientError && (
              <li className="post__recipient-empty post__recipient-error">
                {recipientError}
              </li>
            )}

            {usersStatus === "loading" && (
              <li className="post__recipient-empty">loading users…</li>
            )}

            {usersStatus === "error" && (
              <li className="post__recipient-empty">
                {usersError || "could not load users"}
              </li>
            )}

            {usersStatus === "ready" && filteredUsers.length === 0 && (
              <li className="post__recipient-empty">no users found</li>
            )}

            {usersStatus === "ready" &&
              filteredUsers.map((user) => (
                <li key={user.id}>
                  <button
                    type="button"
                    className={`post__recipient-option${
                      user.id === userId ? " post__recipient-option--you" : ""
                    }${
                      selectedRecipient?.id === user.id
                        ? " post__recipient-option--selected"
                        : ""
                    }`}
                    onClick={() => selectRecipient(user)}
                    disabled={savingRecipient}
                  >
                    <span className="post__recipient-name">
                      <span className="post__recipient-username">
                        @{user.username}
                      </span>
                      {user.id === userId && (
                        <span className="post__recipient-you">YOU</span>
                      )}
                    </span>
                    {user.display_name && (
                      <span className="post__recipient-display">
                        {user.display_name}
                      </span>
                    )}
                  </button>
                </li>
              ))}
          </ul>
        )}

        {draftMissing && (
          <p className="post__draft-missing" role="alert">
            this letter is no longer an editable draft
          </p>
        )}
      </div>

      <div className="post__shell">
        <div className="post__envelope-block">
          <figure className="post__envelope">
            <img
              className="post__envelope-image"
              src="/assets/post_prep/envelope.svg"
              alt="An envelope ready to be addressed"
            />
          </figure>

          {isTimeCapsule && sealDate && (
            <div
              key={sealStampKey}
              className={`post__seal${
                sealDropping ? " post__seal--drop" : ""
              }`}
              role="note"
              aria-label={`sealed until ${sealLabel}`}
            >
              <span className="post__seal-ring" aria-hidden="true" />

              <span className="post__seal-sparks" aria-hidden="true">
                {SEAL_SPARKS.map(([dx, dy], index) => (
                  <i
                    key={index}
                    className="post__seal-spark"
                    style={{
                      "--tx": `${Math.round(dx * SPARK_DISTANCE)}px`,
                      "--ty": `${Math.round(dy * SPARK_DISTANCE)}px`,
                    }}
                  />
                ))}
              </span>

              <img
                className="post__seal-image"
                src="/assets/post_prep/wax.png"
                alt=""
              />
              <span className="post__seal-text">
                sealed until {sealLabel}
              </span>
            </div>
          )}

          {recipientLabel && (
            <p className="post__to">To: {recipientLabel}</p>
          )}
        </div>

        <div className="post__deck">
          <div className="post__rows">
            <div
              className="post__row post__row--stamps"
              role="group"
              aria-label="Stamp options"
            >
              {STAMP_SLOTS.map((slot) => (
                <span
                  key={slot}
                  className="post__slot"
                  aria-hidden="true"
                />
              ))}
            </div>

            <div
              className="post__row post__row--delivery"
              role="group"
              aria-label="Delivery options"
            >
              {DELIVERY_OPTIONS.map((option) => {
                const isCapsule = option === "TIME CAPSULED";

                return (
                  <div key={option} className="post__delivery-slot">
                    <button
                      type="button"
                      className={`post__delivery-option${
                        isCapsule ? " post__delivery-option--capsule" : ""
                      }${
                        deliveryType === option
                          ? " post__delivery-option--selected"
                          : ""
                      }`}
                      aria-pressed={deliveryType === option}
                      onClick={() => chooseDelivery(option)}
                      disabled={isDeliveryOptionDisabled(option)}
                    >
                      {option}
                    </button>

                    {isCapsule && (
                      <button
                        type="button"
                        className="post__delivery-calendar"
                        aria-label="Choose a time capsule date"
                        onClick={openCapsulePicker}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          width="13"
                          height="13"
                          aria-hidden="true"
                          focusable="false"
                        >
                          <rect
                            x="3"
                            y="5"
                            width="18"
                            height="16"
                            rx="2"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                          />
                          <path
                            d="M3 10h18M8 3v4M16 3v4"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                          />
                        </svg>
                      </button>
                    )}
                  </div>
                );
              })}

              {isTimeCapsule && pickerOpen && (
                <TimeCapsuleDate
                  value={capsuleDate}
                  onChange={setCapsuleDate}
                  onSet={confirmCapsuleDate}
                />
              )}
            </div>
          </div>

          <div className="post__submit-column">
            <button
              type="button"
              className="post__submit"
              onClick={postLetter}
              disabled={posting}
            >
              {posting ? "posting…" : "post"}
            </button>

            {postError && (
              <p className="post__post-error" role="alert">
                {postError}
              </p>
            )}
          </div>
        </div>
      </div>

      {leaveRequest && (
        <LeaveConfirm
          message="Are you sure you want to leave?"
          onConfirm={() => finishLeave(leaveRequest)}
          onCancel={cancelLeave}
        />
      )}
    </main>
  );
}

export default Post;
