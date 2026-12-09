/* Draft details that have no safe column on the `letters` row: the UI's
   delivery choices are wider than the database enum, and the capsule date is
   only a proposal until the letter is posted. They are kept in this tab's
   session storage under the draft id, so leaving /post and coming back (or a
   reload) restores them without writing an invalid enum value.

   The recipient is different: it is a real `letters.recipient_id` write made
   by Post.jsx, so it is not stored here. */

const KEY_PREFIX = "postal-clouds:post-details:";

const VALID_DELIVERY_TYPES = new Set([
  "REGULAR",
  "EXPRESS",
  "TIME CAPSULED",
]);

function getSessionStorage() {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return null;
    return window.sessionStorage;
  } catch {
    /* Storage can be unavailable in private modes or sandboxed frames. */
    return null;
  }
}

export function postDetailsKey(draftId) {
  return `${KEY_PREFIX}${draftId}`;
}

function isDateParts(value) {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    Number.isInteger(value.day) &&
    Number.isInteger(value.month) &&
    Number.isInteger(value.year) &&
    value.day >= 1 &&
    value.day <= 31 &&
    value.month >= 0 &&
    value.month <= 11 &&
    value.year >= 1970 &&
    value.year <= 9999
  );
}

/* Anything malformed is dropped rather than trusted: a stale or hand-edited
   entry must never crash the page or restore an invalid choice. */
export function normalizePostDetails(raw) {
  if (!raw || typeof raw !== "object") return null;

  return {
    deliveryType: VALID_DELIVERY_TYPES.has(raw.deliveryType)
      ? raw.deliveryType
      : null,
    capsuleDate: isDateParts(raw.capsuleDate) ? raw.capsuleDate : null,
    sealDate: isDateParts(raw.sealDate) ? raw.sealDate : null,
  };
}

export function defaultCapsuleDate() {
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
}

export function readPostDetails(draftId, store = getSessionStorage()) {
  if (!draftId || !store) return null;

  try {
    const raw = store.getItem(postDetailsKey(draftId));
    if (!raw) return null;

    return normalizePostDetails(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writePostDetails(draftId, details, store = getSessionStorage()) {
  if (!draftId || !store) return;

  try {
    store.setItem(postDetailsKey(draftId), JSON.stringify(details));
  } catch {
    /* A full or unavailable store must not break posting. */
  }
}

export function clearPostDetails(draftId, store = getSessionStorage()) {
  if (!draftId || !store) return;

  try {
    store.removeItem(postDetailsKey(draftId));
  } catch {
    /* Nothing to do if storage is unavailable. */
  }
}
