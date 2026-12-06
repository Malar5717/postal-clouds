import { useState } from "react";
import { Navigate } from "react-router-dom";

import { landingDestination } from "../../lib/profileState";
import { readReturnTo } from "../../lib/returnTo";
import useProfileStatus from "../../lib/useProfileStatus";

/* Post-auth landing. Returning members resume the page they were after;
   everyone without a completed profile goes to setup first. */
function Welcome() {
  /* Capture before any effect can clear the saved destination. */
  const [returnTo] = useState(readReturnTo);
  const { status, row } = useProfileStatus();

  if (status === "loading") return null;

  return <Navigate to={landingDestination(row, returnTo)} replace />;
}

export default Welcome;
