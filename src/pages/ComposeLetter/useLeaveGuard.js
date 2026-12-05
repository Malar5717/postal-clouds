import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

/* Guards a page with unsaved or in-progress work: Browser Back and tab close
   must not silently skip the confirmation. A same-URL history entry absorbs
   the first Back; the leave dialog then either re-arms it (cancel) or sends the
   user where they meant to go. Copying the router's history state keeps its
   index bookkeeping intact.

   `exitTarget` changes what a confirmed Back means. Without it (the composer)
   the user simply goes back as usual. With it (post preparation) the guarded
   page is replaced by that route, so the sentinel never leaves a dead entry
   between the shelf and the page the user came from. */
export default function useLeaveGuard({ active, exitTarget = null }) {
  const navigate = useNavigate();
  const [leaveRequest, setLeaveRequest] = useState(null);
  const sentinelActiveRef = useRef(false);
  const ignorePopRef = useRef(false);
  const leavingRef = useRef(false);
  const pendingExitRef = useRef(null);

  const armHistorySentinel = useCallback(() => {
    if (sentinelActiveRef.current) return;

    ignorePopRef.current = false;
    window.history.pushState(
      { ...window.history.state },
      "",
      window.location.href,
    );
    sentinelActiveRef.current = true;
  }, []);

  const dropHistorySentinel = useCallback(() => {
    if (!sentinelActiveRef.current) return;

    sentinelActiveRef.current = false;
    ignorePopRef.current = true;
    window.history.back();
  }, []);

  useEffect(() => {
    if (!active) return undefined;

    armHistorySentinel();

    function handlePopState() {
      if (leavingRef.current) return;

      if (ignorePopRef.current) {
        ignorePopRef.current = false;
        sentinelActiveRef.current = false;

        /* A confirmed Back first drops the duplicate sentinel entry, then
           replaces the guarded page itself with the requested exit route. */
        const target = pendingExitRef.current;
        pendingExitRef.current = null;

        if (target) navigate(target, { replace: true });

        return;
      }

      /* Re-arm before showing the dialog so a second Back press cannot slip
         past the guard while the user is deciding. */
      sentinelActiveRef.current = false;
      armHistorySentinel();
      setLeaveRequest((current) => current ?? { kind: "back" });
    }

    window.addEventListener("popstate", handlePopState);

    return () => window.removeEventListener("popstate", handlePopState);
  }, [active, armHistorySentinel, navigate]);

  /* A reload or tab close cannot show a custom dialog, so the browser's
     native "leave site?" prompt is the best available guard. */
  useEffect(() => {
    if (!active) return undefined;

    function handleBeforeUnload(event) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [active]);

  /* `destination` lets a caller override where a confirmed leave lands (the
     composer's folder button always opens the drafts shelf). Without it, a
     Back lands where the user came from and a route request uses its own
     `to`. */
  function finishLeave(request, destination = null) {
    if (!request) return;

    if (request.kind === "back") {
      const exitTo = destination ?? exitTarget;

      if (exitTo) {
        /* The re-armed sentinel is the current entry. Go back once to the
           guarded page and let the ignore branch replace it with exitTo.
           Do not mark this as a router navigation: that popstate is ours. */
        pendingExitRef.current = exitTo;
        sentinelActiveRef.current = false;
        ignorePopRef.current = true;
        window.history.back();
        return;
      }

      /* The navigation itself fires popstate; the guard must not treat that
         as another attempt to leave. The re-armed sentinel sits directly above
         the page entry, so going back twice lands where the user came from. */
      leavingRef.current = true;
      navigate(-2);
      return;
    }

    /* The navigation itself fires popstate; the guard must not treat that as
       another attempt to leave. */
    leavingRef.current = true;
    navigate(destination ?? request.to, { replace: true });
  }

  function cancelLeave() {
    setLeaveRequest(null);
    armHistorySentinel();
  }

  return {
    leaveRequest,
    setLeaveRequest,
    armHistorySentinel,
    dropHistorySentinel,
    finishLeave,
    cancelLeave,
  };
}
