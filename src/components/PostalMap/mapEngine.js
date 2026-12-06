/* Deterministic terrain generation copied from
   public/assets/map/postalclouds-map.html. Keep SIZE, CELL, and the seed in
   sync with that file: the meaning of a stored map_x/map_y depends on them. */

export const MAP_SIZE = 640;
export const MAP_CELL = 4;
export const BASE_HOURS = 2;
export const MAX_HOURS = 48;

/* hashString('postal-clouds'), computed once. */
const MAP_SEED = (() => {
  let h = 2166136261;

  for (const c of "postal-clouds") {
    h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  }

  return h >>> 0;
})();

function random2d(x, y) {
  let h = MAP_SEED ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/* Smooth value noise. */
function noise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const sx = (x - xi) ** 2 * (3 - 2 * (x - xi));
  const sy = (y - yi) ** 2 * (3 - 2 * (y - yi));
  const lerp = (a, b, t) => a + (b - a) * t;

  return lerp(
    lerp(random2d(xi, yi), random2d(xi + 1, yi), sx),
    lerp(random2d(xi, yi + 1), random2d(xi + 1, yi + 1), sx),
    sy,
  );
}

/* Height at a point; x and y are 0..1. Edges sink into the sea. */
export function height(x, y) {
  const n = noise(x * 4, y * 4) * 0.6 + noise(x * 8, y * 8) * 0.28 + noise(x * 16, y * 16) * 0.12;
  const fromCentre = Math.hypot(x - 0.5, y - 0.5) * 2;
  return n + 0.35 - fromCentre ** 2 * 0.65;
}

export function isLand(x, y) {
  return height(x, y) > 0.42;
}

/* Nearest land to the centre. */
export function findOffice() {
  for (let r = 0; r < 0.5; r += 0.01) {
    for (let a = 0; a < Math.PI * 2; a += 0.2) {
      const x = 0.5 + r * Math.cos(a);
      const y = 0.5 + r * Math.sin(a);

      if (isLand(x, y)) return { x, y };
    }
  }

  return { x: 0.5, y: 0.5 };
}

/* The drawn post-box artwork. The office point is its centre. Keep these in
   sync with the drawImage call in PostalMap. */
export const OFFICE_WIDTH = 18;
export const OFFICE_HEIGHT = 55;

/* True when a map pixel is covered by the post-box artwork, so it cannot be
   claimed by a user. */
export function isOfficePixel(px, py) {
  const office = findOffice();
  const left = office.x * MAP_SIZE - OFFICE_WIDTH / 2;
  const right = office.x * MAP_SIZE + OFFICE_WIDTH / 2;
  const top = office.y * MAP_SIZE - OFFICE_HEIGHT / 2;
  const bottom = office.y * MAP_SIZE + OFFICE_HEIGHT / 2;
  const x = px + 0.5;
  const y = py + 0.5;

  return x >= left && x <= right && y >= top && y <= bottom;
}

/* Postal Clouds palette: white, soft greys, and very light blush pinks. */
export function colour(h) {
  if (h < 0.3) return "#d9dce0"; // light cool grey ocean
  if (h < 0.42) return "#e8e9ec"; // shallow water
  if (h < 0.47) return "#fffdfd"; // near-white shoreline
  if (h < 0.68) return "#f2dfe5"; // soft pink lowland
  if (h < 0.8) return "#e9cbd5"; // dusty pink hills
  return "#dfb9c7"; // deeper blush peaks
}

/* Corner to corner takes MAX_HOURS. */
export function deliveryHours(a, b) {
  const d = Math.hypot(a.x - b.x, a.y - b.y) / Math.SQRT2;
  return BASE_HOURS + d * (MAX_HOURS - BASE_HOURS);
}

/* One pixel holds one user: snap a click (or a stored point) to the centre of
   its map pixel. The returned x/y are still the normalised 0..1 contract used
   by the database. */
export function pointToPixel(point) {
  const px = Math.min(
    MAP_SIZE - 1,
    Math.max(0, Math.floor((point?.x ?? 0) * MAP_SIZE)),
  );
  const py = Math.min(
    MAP_SIZE - 1,
    Math.max(0, Math.floor((point?.y ?? 0) * MAP_SIZE)),
  );

  return {
    px,
    py,
    x: (px + 0.5) / MAP_SIZE,
    y: (py + 0.5) / MAP_SIZE,
  };
}

export function pixelKey(px, py) {
  return `${px},${py}`;
}
