/* Pure rules for the profile-completion gate. Kept free of React and Supabase
   so the flow decisions can be unit tested. */

/* Fired after a profile row is created, so open screens can reload. */
export const PROFILE_READY_EVENT = "postal-clouds:profile-ready";

/* A completed profile is a real row with a map location. Rows created by the
   old automatic sign-in flow have no coordinates and count as incomplete. */
export function isProfileComplete(row) {
  return Boolean(row && row.map_x != null && row.map_y != null);
}

/* Where an authenticated visitor belongs after auth (or from the preloader).
   Incomplete profiles always go to setup, even if they were headed elsewhere;
   complete profiles resume the saved destination. */
export function landingDestination(row, returnTo = null) {
  return isProfileComplete(row) ? (returnTo ?? "/home") : "/profile-setup";
}

/* What a member-only route should do once the profile lookup settles. */
export function profileGate(status) {
  if (status === "loading") return "wait";
  if (status === "complete") return "allow";
  return "prompt";
}

/* Whether an insert must be dropped. The first row is only created by the
   explicit save button (armed) and only with a complete map location, so
   autosave, tab-hide flushes, and skipping setup never create a profile.
   Updates to an existing row are never blocked. */
export function shouldSkipInsert({ inserting, armed, mapX, mapY }) {
  if (!inserting) return false;

  return !armed || mapX == null || mapY == null;
}
