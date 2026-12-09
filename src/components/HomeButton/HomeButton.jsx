import { useNavigate } from "react-router-dom";

import "./HomeButton.css";

/* Shared [home] shortcut, pinned to the top-left corner. It normally just
   navigates to /home; pages that guard unsaved work (the composer) pass
   `onClick` so their leave prompt runs before anything is abandoned. */
function HomeButton({ onClick = null }) {
  const navigate = useNavigate();

  function goHome() {
    if (onClick) {
      onClick();
      return;
    }

    navigate("/home");
  }

  return (
    <button
      type="button"
      className="home-button"
      onClick={goHome}
      aria-label="Go home"
    >
      &lt;
    </button>
  );
}

export default HomeButton;
