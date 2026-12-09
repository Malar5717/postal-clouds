import { useNavigate } from "react-router-dom";

import { clearReturnTo } from "../../lib/returnTo";
import "./AuthCloseButton.css";

/* Shared close control for the Clerk auth pages and profile setup. Closing
   abandons the pending return destination and opens Home. A page with unsaved
   work can pass `onClose` to intercept the click and confirm first. */
function AuthCloseButton({ onClose = null, className = "" }) {
  const navigate = useNavigate();

  function close() {
    if (onClose) {
      onClose();
      return;
    }

    clearReturnTo();
    navigate("/home", { replace: true });
  }

  return (
    <button
      type="button"
      className={`auth-close ${className}`.trim()}
      aria-label="Close and go home"
      onClick={close}
    >
      <span aria-hidden="true">&times;</span>
    </button>
  );
}

export default AuthCloseButton;
