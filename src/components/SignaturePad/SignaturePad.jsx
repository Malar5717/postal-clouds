import { useCallback, useEffect, useRef, useState } from "react";
import ReactSignatureCanvas from "react-signature-canvas";

import "./SignaturePad.css";

/* react-signature-canvas ships a UMD build whose CJS export is
   { default: Component }; normalize it for Vite's interop. */
const SignatureCanvas =
  ReactSignatureCanvas?.default?.default ??
  ReactSignatureCanvas?.default ??
  ReactSignatureCanvas;

/* signature_pad defaults to 0.5-2.5px. A lower ceiling keeps the pen line
   delicate at normal drawing speed. */
const SIGNATURE_MIN_WIDTH = 0.4;
const SIGNATURE_MAX_WIDTH = 1.4;

/* A small transparent drawing pad. The parent owns the PNG data URL so the
   compose recovery buffer can restore it after a reload and the autosave queue
   can upload it.

   `initialImage` is an optional already-loaded (CORS-enabled) image element.
   Drawing it straight onto the canvas avoids turning the Cloudinary URL into a
   data URL first; the pad reports the resulting PNG through onImageRestored so
   the parent can keep its usual data-URL state. */
function SignaturePad({
  initialData = null,
  initialImage = null,
  onChange,
  onImageRestored,
  className = "",
}) {
  const canvasRef = useRef(null);
  const boxRef = useRef(null);
  const restoredRef = useRef(false);
  const dataUrlRef = useRef(initialData);
  const onChangeRef = useRef(onChange);
  const onImageRestoredRef = useRef(onImageRestored);
  const [hasSignature, setHasSignature] = useState(
    Boolean(initialData || initialImage),
  );

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onImageRestoredRef.current = onImageRestored;
  }, [onImageRestored]);

  /* Restore once after the canvas has mounted and been sized by the library.
     A preloaded image is drawn directly (no blob round-trip); a data URL goes
     through the signature_pad API as before. */
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;

    const canvas = canvasRef.current;
    if (!canvas) return;

    if (initialImage) {
      const element = canvas.getCanvas();

      if (!element) return;

      /* Match the backing store to the CSS box before drawing, otherwise the
         image is painted at the canvas' default 300×150 resolution and then
         stretched by the resize observer. */
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const width = element.offsetWidth;
      const height = element.offsetHeight;

      if (width && height) {
        element.width = Math.round(width * ratio);
        element.height = Math.round(height * ratio);
      }

      const drawWidth = width || element.width;
      const drawHeight = height || element.height;

      try {
        const context = element.getContext("2d");

        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.drawImage(initialImage, 0, 0, drawWidth, drawHeight);

        /* Proves the canvas is untainted and gives the parent the same PNG
           shape it expects from a user-drawn signature. */
        const dataUrl = element.toDataURL("image/png");

        dataUrlRef.current = dataUrl;
        /* `hasSignature` already starts true whenever initialImage is set, so
           success needs no state update here. */
        onImageRestoredRef.current?.(dataUrl);
      } catch {
        /* CORS headers were missing after all: drop the pixels and let the
           caller fall back to the fetch → blob conversion. Resetting the
           backing store also clears the tainted-origin flag. The parent
           remounts the pad with a fresh key, so defer the state reset. */
        element.width = Math.max(element.width, 1);
        dataUrlRef.current = null;
        queueMicrotask(() => setHasSignature(false));
        onImageRestoredRef.current?.(null);
      }

      return;
    }

    if (initialData) {
      canvas.fromDataURL(initialData);
    }
  }, [initialData, initialImage]);

  /* react-signature-canvas clears on window resize by default. Instead, keep
     the bitmap matched to the CSS box and redraw the existing image scaled to
     the new size. */
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;

    let frame = null;

    function resize() {
      const canvas = canvasRef.current;
      const element = canvas?.getCanvas();
      if (!canvas || !element) return;

      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const width = element.offsetWidth;
      const height = element.offsetHeight;

      if (!width || !height) return;

      const nextWidth = Math.round(width * ratio);
      const nextHeight = Math.round(height * ratio);

      if (element.width === nextWidth && element.height === nextHeight) {
        return;
      }

      const dataUrl = dataUrlRef.current;

      element.width = nextWidth;
      element.height = nextHeight;

      const context = element.getContext("2d");
      if (context) context.scale(ratio, ratio);

      canvas.clear();

      if (dataUrl) {
        canvas.fromDataURL(dataUrl, { width, height });
      }

      setHasSignature(Boolean(dataUrl));
    }

    const observer = new ResizeObserver(() => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(resize);
    });

    observer.observe(box);

    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const handleBegin = useCallback(() => {
    setHasSignature(true);
  }, []);

  const handleEnd = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const empty = canvas.isEmpty();
    const dataUrl = empty ? null : canvas.toDataURL("image/png");

    dataUrlRef.current = dataUrl;
    setHasSignature(!empty);
    onChangeRef.current?.(dataUrl);
  }, []);

  function clear() {
    const canvas = canvasRef.current;
    if (!canvas) return;

    canvas.clear();
    dataUrlRef.current = null;
    setHasSignature(false);
    onChangeRef.current?.(null);
  }

  return (
    <div
      className={`signature-pad ${className}`.trim()}
      data-signed={hasSignature}
    >
      {hasSignature && (
        <button
          type="button"
          className="signature-pad__clear"
          aria-label="Clear signature"
          onClick={clear}
        >
          clear
        </button>
      )}

      <div className="signature-pad__box" ref={boxRef}>
        <SignatureCanvas
          ref={canvasRef}
          penColor="#000"
          backgroundColor="rgba(0,0,0,0)"
          minWidth={SIGNATURE_MIN_WIDTH}
          maxWidth={SIGNATURE_MAX_WIDTH}
          clearOnResize={false}
          canvasProps={{
            className: "signature-pad__canvas",
            "aria-label": "Signature drawing area",
          }}
          onBegin={handleBegin}
          onEnd={handleEnd}
        />

        {!hasSignature && (
          <span className="signature-pad__placeholder" aria-hidden="true">
            sign here
          </span>
        )}
      </div>
    </div>
  );
}

export default SignaturePad;
