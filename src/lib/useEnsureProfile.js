/* Creates the signed-in user's `public.users` row when it is missing.

   The row is not optional: `letters.sender_id` references it, and the post
   page's recipient picker needs it to show the "YOU" entry and to accept
   self-addressing. `/profile-setup` is still the place to edit the profile,
   but it is skippable, so nothing used to create the row automatically.

   Clerk's username is the table's unique key, so accounts without one cannot
   be inserted here; they still need `/profile-setup` (which explains why). */

import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useUser } from "@clerk/clerk-react";

import { useSupabase } from "./SupabaseProvider";

/* The post page listens for this so a picker that mounted before the insert
   can reload the directory. */
export const PROFILE_READY_EVENT = "postal-clouds:profile-ready";

/* Module-level, so navigating between pages does not repeat the check. */
const ensuredIds = new Set();

export default function useEnsureProfile() {
  const { isLoaded, user } = useUser();
  const supabase = useSupabase();
  const { pathname } = useLocation();

  const userId = user?.id ?? null;
  const username = user?.username ?? null;
  const displayName = user?.fullName?.trim() || null;

  useEffect(() => {
    if (!isLoaded || !userId || !supabase || !username) return undefined;

    /* The profile page owns the insert flow while it is open; running this
       beside it would make its own insert race with ours. */
    if (pathname === "/profile-setup") return undefined;

    if (ensuredIds.has(userId)) return undefined;

    let cancelled = false;

    async function ensureProfileRow() {
      const { data, error } = await supabase
        .from("users")
        .select("id")
        .eq("id", userId)
        .maybeSingle();

      if (cancelled || error) return;

      if (data) {
        ensuredIds.add(userId);
        return;
      }

      const { error: insertError } = await supabase.from("users").insert({
        id: userId,
        username,
        display_name: displayName,
      });

      if (cancelled) return;

      /* 23505 means a concurrent insert (another tab, or the profile page)
         already claimed the row. */
      if (insertError && insertError.code !== "23505") return;

      ensuredIds.add(userId);
      window.dispatchEvent(new Event(PROFILE_READY_EVENT));
    }

    ensureProfileRow();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, userId, username, displayName, pathname, supabase]);
}
