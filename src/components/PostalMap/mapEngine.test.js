import assert from "node:assert/strict";
import test from "node:test";

import {
  MAP_SIZE,
  MAX_HOURS,
  deliveryHours,
  findOffice,
  height,
  isLand,
  isOfficePixel,
  pixelKey,
  pointToPixel,
} from "./mapEngine.js";

/* These lock the map's physical contract: stored map_x/map_y mean nothing if
   the seed, size, or pixel snapping changes. */

test("the centre is land and the far corner is sea", () => {
  assert.equal(isLand(0.5, 0.5), true);
  assert.equal(isLand(0.01, 0.01), false);
  assert.equal(isLand(findOffice().x, findOffice().y), true);
});

test("clicks snap to the centre of a unique pixel", () => {
  const first = pointToPixel({ x: 0.42, y: 0.61 });
  const neighbour = pointToPixel({ x: 0.4205, y: 0.61 });

  assert.deepEqual(first, { px: 268, py: 390, x: 0.41953125, y: 0.61015625 });
  assert.equal(neighbour.px, 269);
  assert.notEqual(pixelKey(first.px, first.py), pixelKey(neighbour.px, neighbour.py));
});

test("snapping is idempotent, so a stored point reloads unchanged", () => {
  const once = pointToPixel({ x: 0.42, y: 0.61 });
  assert.deepEqual(pointToPixel(once), once);
});

test("edges clamp into the canvas", () => {
  assert.deepEqual(pointToPixel({ x: 1, y: 1 }), {
    px: 639,
    py: 639,
    x: 0.99921875,
    y: 0.99921875,
  });
  assert.deepEqual(pointToPixel({ x: -1, y: -1 }), {
    px: 0,
    py: 0,
    x: 0.00078125,
    y: 0.00078125,
  });
});

test("height is deterministic", () => {
  assert.equal(height(0.5, 0.5), 0.6991589153253377);
});

test("the post office footprint is unavailable to users", () => {
  const office = findOffice();
  const px = Math.floor(office.x * MAP_SIZE);
  const py = Math.floor(office.y * MAP_SIZE);

  assert.equal(isOfficePixel(px, py), true);
  assert.equal(isOfficePixel(px + 20, py), false);
  assert.equal(isOfficePixel(0, 0), false);
});

test("corner to corner takes the advertised maximum", () => {
  assert.equal(MAX_HOURS, 48);
  assert.equal(deliveryHours({ x: 0, y: 0 }, { x: 1, y: 1 }), MAX_HOURS);
});
