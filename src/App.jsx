import { Route, Routes } from "react-router-dom";

import RequireAuth from "./components/RequireAuth/RequireAuth";
import RequireProfile from "./components/RequireProfile/RequireProfile";
import SignedInLayout from "./components/SignedInLayout/SignedInLayout";
import Preloader from "./pages/Preloader/Preloader";
import Auth from "./pages/Auth/Auth";
import SignUp from "./pages/Auth/SignUp/SignUp";
import SignIn from "./pages/Auth/SignIn/SignIn";
import SsoCallback from "./pages/Auth/SsoCallback";
import Welcome from "./pages/Auth/Welcome";
import Home from "./pages/Home/Home";
import ProfileSetup from "./pages/ProfileSetup/ProfileSetup";
import HouseDesk from "./pages/HouseDesk/HouseDesk";
import ReadLetter from "./pages/ReadLetter/ReadLetter";
import PostOfficeDesk from "./pages/PostOfficeDesk/PostOfficeDesk";
import ComposeLetter from "./pages/ComposeLetter/ComposeLetter";
import Drafts from "./pages/Drafts/Drafts";
import Post from "./pages/Post/Post";
// import TestSupabase from "./lib/TestSupabase.jsx";

import "./App.css";

function App() {
  return (
    <>
      {/* <TestSupabase /> */}
      <Routes>
        <Route path="/" element={<Preloader />} />

        <Route path="/auth" element={<Auth />} />
        <Route path="/auth/sign-up/*" element={<SignUp />} />
        <Route path="/auth/sign-in/*" element={<SignIn />} />
        <Route path="/auth/sso-callback" element={<SsoCallback />} />

        <Route path="/home" element={<Home />} />

        {/* Signed-in only. Anonymous visitors get the AuthPrompt, including on
            direct URLs. */}
        <Route element={<RequireAuth />}>
          <Route path="/welcome" element={<Welcome />} />
          <Route path="/profile-setup" element={<ProfileSetup />} />

          {/* Member areas need a completed profile (row + map location). */}
          <Route element={<RequireProfile />}>
            <Route element={<SignedInLayout />}>
              <Route path="/letters" element={<HouseDesk />} />
              <Route path="/letters/:letterId" element={<ReadLetter />} />
              <Route path="/post-office" element={<PostOfficeDesk />} />
              <Route path="/post-office/drafts" element={<Drafts />} />
              <Route path="/post-office/compose" element={<ComposeLetter />} />
              <Route
                path="/post-office/compose/:draftId"
                element={<ComposeLetter />}
              />
              <Route path="/post-office/post" element={<Post />} />
              <Route path="/post-office/post/:draftId" element={<Post />} />
            </Route>
          </Route>
        </Route>
      </Routes>
    </>
  );
}

export default App;
