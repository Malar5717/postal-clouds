import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";

import { useSupabase } from "./SupabaseProvider";
import { PROFILE_READY_EVENT, isProfileComplete } from "./profileState";

/* Reads the signed-in user's public.users row and exposes whether it is
   complete. Nothing is inserted here: the row appears only after ProfileSetup
   saves a location. */
export default function useProfileStatus() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const supabase = useSupabase();
  const [remote, setRemote] = useState({
    userId: null,
    status: "loading",
    row: null,
  });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !userId || !supabase) return undefined;

    let cancelled = false;

    async function load() {
      const { data, error } = await supabase
        .from("users")
        .select("id, map_x, map_y")
        .eq("id", userId)
        .maybeSingle();

      if (cancelled) return;

      setRemote({
        userId,
        status: error
          ? "error"
          : isProfileComplete(data)
            ? "complete"
            : "incomplete",
        row: error ? null : (data ?? null),
      });
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, userId, supabase, reloadKey]);

  const refresh = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    window.addEventListener(PROFILE_READY_EVENT, refresh);

    return () => window.removeEventListener(PROFILE_READY_EVENT, refresh);
  }, [refresh]);

  let status = "loading";

  if (isLoaded && !isSignedIn) {
    status = "signed-out";
  } else if (
    isLoaded &&
    isSignedIn &&
    remote.userId === userId &&
    remote.status !== "loading"
  ) {
    status = remote.status;
  }

  return {
    status,
    row: remote.userId === userId ? remote.row : null,
    refresh,
  };
}
