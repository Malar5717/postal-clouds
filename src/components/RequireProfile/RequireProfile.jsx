import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";

import AuthPrompt from "../AuthPrompt/AuthPrompt";
import { profileGate } from "../../lib/profileState";
import useProfileStatus from "../../lib/useProfileStatus";

/* Member-only route guard, nested inside RequireAuth. A signed-in visitor
   without a completed profile gets the shared prompt instead of the page, so
   they can browse but cannot send or receive letters. */
function RequireProfile() {
  const { isLoaded, isSignedIn } = useAuth();
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const { status } = useProfileStatus();

  if (!isLoaded || !isSignedIn) return null;

  const gate = profileGate(status);
  if (gate === "wait") return null;
  if (gate === "allow") return <Outlet />;

  return (
    <AuthPrompt
      variant="profile"
      returnTo={`${pathname}${search}${hash}`}
      onClose={() => navigate("/home", { replace: true })}
    />
  );
}

export default RequireProfile;
