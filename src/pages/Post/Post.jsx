import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";

import { useSupabase } from "../../lib/SupabaseProvider";
import { PROFILE_READY_EVENT } from "../../lib/useEnsureProfile";
import useLeaveGuard from "../ComposeLetter/useLeaveGuard";
import TimeCapsuleDate from "./TimeCapsuleDate";
import "./Post.css";

/* Placeholder slots for the stamp row. Stamps are decorative for now;
   delivery selection is local only until the posting flow is wired. */
const STAMP_SLOTS = ["stamp-1", "stamp-2", "stamp-3", "stamp-4", "stamp-5"];
const DELIVERY_OPTIONS = ["REGULAR", "EXPRESS", "TIME CAPSULED"];

const CAPSULE_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function formatCapsuleDate({ day, month, year }) {
  return CAPSULE_DATE_FORMAT.format(new Date(year, month, day));
}

/* Post preparation for a saved draft. A confirmed Browser Back leaves the
   letter in the drafts shelf, so the same useLeaveGuard sentinel that protects
   unsaved compose edits also protects the draft here. */
function Post() {
  const { draftId = null } = useParams();
  const { userId } = useAuth();
  const supabase = useSupabase();
  const { leaveRequest, cancelLeave, finishLeave } = useLeaveGuard({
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
  const [deliveryType, setDeliveryType] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [usersReloadKey, setUsersReloadKey] = useState(0);
  /* A time capsule defaults to the same date next year, so the wheel always
     starts on a sensible, future day. */
  const [capsuleDate, setCapsuleDate] = useState(() => {
    const now = new Date();
    const initial = new Date(
      now.getFullYear() + 1,
      now.getMonth(),
      now.getDate(),
    );

    return {
      day: initial.getDate(),
      month: initial.getMonth(),
      year: initial.getFullYear(),
    };
  });
  /* Only a SET click freezes the date onto the seal. Changing the wheels
     afterwards leaves the stamp alone until SET is pressed again. */
  const [sealDate, setSealDate] = useState(null);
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
         delivery choice that is valid for it. */
      if (savedRecipientId && savedRecipientId === userId) {
        setDeliveryType("TIME CAPSULED");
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
  }

  function openCapsulePicker() {
    setDeliveryType("TIME CAPSULED");
    setPickerOpen(true);
  }

  function confirmCapsuleDate() {
    setSealDate(capsuleDate);
    setPickerOpen(false);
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

  return (
    <main className="post">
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
              className="post__seal"
              role="note"
              aria-label={`sealed until ${sealLabel}`}
            >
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

          <button type="button" className="post__submit">
            post
          </button>
        </div>
      </div>

      {leaveRequest && (
        <div
          className="post__dialog-backdrop"
          onClick={cancelLeave}
          onKeyDown={(event) => {
            if (event.key === "Escape") cancelLeave();
          }}
        >
          <div
            className="post__dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="post-leave-title"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="post__dialog-text" id="post-leave-title">
              Move this letter to drafts?
            </p>

            <div className="post__dialog-actions">
              <button
                type="button"
                className="post__dialog-button"
                onClick={() => finishLeave(leaveRequest)}
                autoFocus
              >
                Yes
              </button>

              <button
                type="button"
                className="post__dialog-button"
                onClick={cancelLeave}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default Post;
