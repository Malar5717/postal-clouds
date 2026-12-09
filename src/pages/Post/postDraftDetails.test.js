import assert from "node:assert/strict";
import test from "node:test";

import {
  clearPostDetails,
  defaultCapsuleDate,
  normalizePostDetails,
  postDetailsKey,
  readPostDetails,
  writePostDetails,
} from "./postDraftDetails.js";

/* A tiny in-memory stand-in for window.sessionStorage. */
function fakeStore(initial = {}) {
  const data = new Map(Object.entries(initial));

  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    has: (key) => data.has(key),
  };
}

const date = { day: 14, month: 5, year: 2029 };

test("details round-trip through the tab store", () => {
  const store = fakeStore();
  const details = {
    deliveryType: "TIME CAPSULED",
    capsuleDate: date,
    sealDate: date,
  };

  writePostDetails("draft-1", details, store);

  assert.deepEqual(readPostDetails("draft-1", store), details);
});

test("each draft id gets its own entry", () => {
  const store = fakeStore();

  writePostDetails("a", { deliveryType: "EXPRESS" }, store);

  assert.equal(readPostDetails("b", store), null);
  assert.equal(store.getItem(postDetailsKey("a")).includes("EXPRESS"), true);
});

test("malformed or unknown values fall back to null", () => {
  assert.deepEqual(
    normalizePostDetails({
      deliveryType: "PIGEON",
      capsuleDate: { day: 0, month: 13, year: 2029 },
      sealDate: "soon",
    }),
    { deliveryType: null, capsuleDate: null, sealDate: null },
  );
  assert.equal(normalizePostDetails(null), null);
  assert.equal(normalizePostDetails("nope"), null);
});

test("invalid JSON in storage is ignored, not thrown", () => {
  const store = fakeStore({ [postDetailsKey("x")]: "{not json" });

  assert.equal(readPostDetails("x", store), null);
});

test("clearing removes the saved details", () => {
  const store = fakeStore();
  writePostDetails("draft-2", { deliveryType: "REGULAR" }, store);
  clearPostDetails("draft-2", store);

  assert.equal(readPostDetails("draft-2", store), null);
});

test("a missing draft id is never stored", () => {
  const store = fakeStore();

  writePostDetails(null, { deliveryType: "EXPRESS" }, store);

  assert.equal(store.has(postDetailsKey(null)), false);
});

test("the default capsule date is in the future", () => {
  const fallback = defaultCapsuleDate();
  const today = new Date();

  assert.equal(fallback.year, today.getFullYear() + 1);
  assert.equal(fallback.month, today.getMonth());
});
