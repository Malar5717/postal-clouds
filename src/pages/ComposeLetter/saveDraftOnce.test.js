import test from "node:test";
import assert from "node:assert/strict";

import saveDraftOnce from "./saveDraftOnce.js";

/* Minimal stand-in for the two write shapes draftApi uses:
   update(...).eq(...).eq(...).eq(...).select(...).single()
   insert(...).select(...).single() */
function fakeClient({ data }) {
  const calls = { insert: 0, update: 0, values: null };

  function chain(values) {
    const builder = {
      eq: () => builder,
      select: () => builder,
      single: async () => ({ data, error: null }),
    };

    calls.values = values;
    return builder;
  }

  return {
    calls,
    client: {
      from: () => ({
        update: (values) => {
          calls.update += 1;
          return chain(values);
        },
        insert: (values) => {
          calls.insert += 1;
          return chain(values);
        },
      }),
    },
  };
}

function makeValues(overrides = {}) {
  return {
    title: "A letter",
    text: "Body text",
    signatureData: null,
    signatureUrl: null,
    signatureDirty: false,
    draftId: null,
    fontSize: 18,
    maxFontSize: 40,
    ...overrides,
  };
}

function makeRefs(current) {
  return {
    latestValuesRef: { current },
    uploadedSignatureRef: { current: { dataUrl: null, url: null } },
    loadedDraftIdRef: { current: null },
  };
}

function runSave({ refs, client, navigate, options = {} }) {
  const calls = { draftIds: [], signatureUrls: [], dirty: [] };

  return saveDraftOnce({
    userId: "user-1",
    supabase: client,
    navigate,
    ...refs,
    setDraftId: (id) => calls.draftIds.push(id),
    setSignatureUrl: (url) => calls.signatureUrls.push(url),
    setSignatureDirty: (dirty) => calls.dirty.push(dirty),
    ...options,
  }).then((result) => ({ result, calls }));
}

test("an existing draft is updated, never inserted or redirected", async () => {
  const refs = makeRefs(makeValues({ draftId: "draft-1" }));
  const fake = fakeClient({ data: { id: "draft-1" } });
  const navigations = [];

  const { result } = await runSave({
    refs,
    client: fake.client,
    navigate: (...args) => navigations.push(args),
  });

  assert.equal(result.data.id, "draft-1");
  assert.equal(fake.calls.update, 1);
  assert.equal(fake.calls.insert, 0);
  assert.deepEqual(navigations, []);
});

test("a first save adopts the inserted id without navigating when asked", async () => {
  const refs = makeRefs(makeValues());
  const fake = fakeClient({ data: { id: "new-1" } });
  const navigations = [];

  const { result, calls } = await runSave({
    refs,
    client: fake.client,
    navigate: (...args) => navigations.push(args),
    options: { explicit: true, navigateOnInsert: false },
  });

  assert.equal(result.data.id, "new-1");
  assert.equal(fake.calls.insert, 1);
  assert.equal(fake.calls.update, 0);
  assert.equal(fake.calls.values.status, "DRAFT");
  assert.equal(fake.calls.values.is_explicitly_saved, true);
  assert.equal(refs.latestValuesRef.current.draftId, "new-1");
  assert.equal(refs.loadedDraftIdRef.current, "new-1");
  assert.deepEqual(calls.draftIds, ["new-1"]);
  assert.deepEqual(navigations, []);
});

test("the usual insert redirect still replaces the composer URL by default", async () => {
  const refs = makeRefs(makeValues());
  const fake = fakeClient({ data: { id: "new-2" } });
  const navigations = [];

  await runSave({
    refs,
    client: fake.client,
    navigate: (...args) => navigations.push(args),
  });

  assert.deepEqual(navigations, [
    ["/post-office/compose/new-2", { replace: true }],
  ]);
});
