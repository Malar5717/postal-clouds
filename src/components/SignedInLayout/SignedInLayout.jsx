import { Outlet, useLocation } from "react-router-dom";

import HomeButton from "../HomeButton/HomeButton";
import SignedInTools from "../SignedInTools/SignedInTools";

/* Pathless layout for pages that require a Clerk session. Sitting inside
   RequireAuth means the tools only render for signed-in visitors.

   The composer and the post-preparation page own their home shortcut because
   leaving edited/waiting work has to run a save/discard prompt first; every
   other member page uses the shared one pinned to the top-left corner. */
const COMPOSE_PREFIX = "/post-office/compose";
const POST_PREP_PREFIX = "/post-office/post";

function SignedInLayout() {
  const { pathname } = useLocation();
  const isGuardedPage =
    pathname.startsWith(COMPOSE_PREFIX) ||
    pathname.startsWith(POST_PREP_PREFIX);

  return (
    <>
      {!isGuardedPage && <HomeButton />}
      <SignedInTools />
      <Outlet />
    </>
  );
}

export default SignedInLayout;
