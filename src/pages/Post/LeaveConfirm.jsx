import { useEffect, useId, useRef } from "react";

import "./LeaveConfirm.css";

/* Plain yes/no guard for a page whose work is already saved. Unlike the
   composer's illustrated LeaveChoice, there is nothing to save or discard
   here, so a single confirmation is enough. */
function LeaveConfirm({
  message = "Are you sure you want to leave?",
  onConfirm,
  onCancel,
}) {
  const panelRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape") onCancel();
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  return (
    <div className="leave-confirm" onClick={onCancel}>
      <div
        ref={panelRef}
        className="leave-confirm__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="leave-confirm__message" id={titleId}>
          {message}
        </h2>

        <div className="leave-confirm__actions">
          <button
            type="button"
            className="leave-confirm__button"
            onClick={onCancel}
          >
            No
          </button>

          <button
            type="button"
            className="leave-confirm__button leave-confirm__button--yes"
            onClick={onConfirm}
          >
            Yes
          </button>
        </div>
      </div>
    </div>
  );
}

export default LeaveConfirm;
