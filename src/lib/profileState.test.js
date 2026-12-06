import assert from "node:assert/strict";
import test from "node:test";

import {
  isProfileComplete,
  landingDestination,
  profileGate,
  shouldSkipInsert,
} from "./profileState.js";

/* The profile-completion gate decides whether a signed-in user may send and
   receive letters. These tests lock the decisions, not the UI. */

test("a missing row is incomplete", () => {
  assert.equal(isProfileComplete(null), false);
  assert.equal(isProfileComplete(undefined), false);
});

test("a row without both coordinates is incomplete", () => {
  assert.equal(isProfileComplete({ map_x: null, map_y: null }), false);
  assert.equal(isProfileComplete({ map_x: 0.5, map_y: null }), false);
  assert.equal(isProfileComplete({ map_x: null, map_y: 0.5 }), false);
});

test("a row with both coordinates is complete, including zero", () => {
  assert.equal(isProfileComplete({ map_x: 0.5, map_y: 0.5 }), true);
  assert.equal(isProfileComplete({ map_x: 0, map_y: 0 }), true);
});

test("incomplete users always land on setup, even with a saved destination", () => {
  assert.equal(landingDestination(null, "/post-office"), "/profile-setup");
  assert.equal(
    landingDestination({ map_x: null, map_y: null }, "/letters"),
    "/profile-setup",
  );
});

test("complete users resume the saved destination or go home", () => {
  const complete = { map_x: 0.2, map_y: 0.8 };

  assert.equal(landingDestination(complete, "/post-office"), "/post-office");
  assert.equal(landingDestination(complete), "/home");
  assert.equal(landingDestination(complete, null), "/home");
});

test("member-only routes wait, allow, or prompt", () => {
  assert.equal(profileGate("loading"), "wait");
  assert.equal(profileGate("complete"), "allow");
  assert.equal(profileGate("incomplete"), "prompt");
  assert.equal(profileGate("error"), "prompt");
  assert.equal(profileGate("signed-out"), "prompt");
});

test("autosave and skip never create the first row", () => {
  const map = { mapX: 0.5, mapY: 0.5 };

  assert.equal(shouldSkipInsert({ inserting: true, armed: false, ...map }), true);
  assert.equal(
    shouldSkipInsert({ inserting: true, armed: false, mapX: null, mapY: null }),
    true,
  );
});

test("the first row needs an armed save and both coordinates", () => {
  assert.equal(
    shouldSkipInsert({ inserting: true, armed: true, mapX: 0.5, mapY: null }),
    true,
  );
  assert.equal(
    shouldSkipInsert({ inserting: true, armed: true, mapX: null, mapY: 0.5 }),
    true,
  );
  assert.equal(
    shouldSkipInsert({ inserting: true, armed: true, mapX: 0, mapY: 0 }),
    false,
  );
});

test("updates to an existing row are never blocked", () => {
  assert.equal(
    shouldSkipInsert({ inserting: false, armed: false, mapX: null, mapY: null }),
    false,
  );
});
