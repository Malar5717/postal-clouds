import { useEffect, useId, useRef } from "react";

import "./LeaveChoice.css";

/* Shared leave prompt for screens with unsaved work. Two characters stand in
   for a Yes/No dialog: the dustbin drops the local changes, the folder saves
   them (when the caller has something to save). Labels are revealed on
   hover/focus; coarse pointers show them permanently so a tap is never
   guessing. */
function LeaveChoice({
  saving = false,
  message = "Leave?",
  discardLabel = "Leave without saving?",
  saveLabel = "Save as draft!",
  onDiscard,
  onSave,
  onCancel,
}) {
  const panelRef = useRef(null);
  const titleId = useId();

  /* Focus the dialog itself, not either choice: the folder should not look
     pre-selected, and the first Tab then lands on the dustbin. */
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
    <div className="leave-choice" onClick={onCancel}>
      <div
        ref={panelRef}
        className="leave-choice__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="leave-choice__choices">
          <button
            type="button"
            className="leave-choice__choice leave-choice__choice--bin"
            onClick={onDiscard}
            disabled={saving}
            aria-label={discardLabel}
          >
            <span className="leave-choice__art">
              <img
                src="/assets/confirmation/bin.svg"
                alt=""
                draggable="false"
              />
            </span>
            <span className="leave-choice__label" aria-hidden="true">
              {discardLabel}
            </span>
          </button>

          <button
            type="button"
            className="leave-choice__choice leave-choice__choice--draft"
            onClick={onSave}
            disabled={saving}
            aria-label={saveLabel}
          >
            <span className="leave-choice__art">
              <img
                src="/assets/confirmation/draft.svg"
                alt=""
                draggable="false"
              />
            </span>
            <span className="leave-choice__label" aria-hidden="true">
              {saveLabel}
            </span>
          </button>
        </div>

        <h2 className="leave-choice__message" id={titleId}>
          {message}
        </h2>
      </div>
    </div>
  );
}

export default LeaveChoice;
