import { useEffect, useRef, useState } from "react";

import {
  MAP_CELL,
  MAP_SIZE,
  OFFICE_HEIGHT,
  OFFICE_WIDTH,
  colour,
  findOffice,
  height,
  isLand,
  isOfficePixel,
  pixelKey,
  pointToPixel,
} from "./mapEngine";
import { POST_BOX_SRC } from "./mapPostBox";
import "./PostalMap.css";

const OCCUPANT_RED = "#b3261e";

/* Interactive view limits. The view is kept inside the 640×640 world, so the
   map frame never shows blank space. */
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const DRAG_THRESHOLD = 4;

function clampView({ scale, tx, ty }) {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
  const min = MAP_SIZE * (1 - zoom);
  const max = 0;

  return {
    scale: zoom,
    tx: zoom === 1 ? 0 : Math.min(max, Math.max(min, tx)),
    ty: zoom === 1 ? 0 : Math.min(max, Math.max(min, ty)),
  };
}

/* Canvas port of public/assets/map/postalclouds-map.html. The generation and
   drawing are unchanged. Saved positions are red dots; occupantLabels controls
   whether other users' dots carry their usernames, and single-pin mode labels
   the signed-in user's own dot. */
function PostalMap({
  pins = [],
  occupants = [],
  maxPins = 2,
  selfLabel = "",
  occupantLabels = true,
  onChange,
}) {
  const canvasRef = useRef(null);
  const drawRef = useRef(null);
  const pinsRef = useRef(pins);
  const occupantsRef = useRef(occupants);
  const maxPinsRef = useRef(maxPins);
  const selfLabelRef = useRef(selfLabel);
  const occupantLabelsRef = useRef(occupantLabels);
  const invalidRef = useRef(null);
  const lastSignatureRef = useRef(null);
  const [invalidPoint, setInvalidPoint] = useState(null);

  /* Zoom/pan live in refs: moving the view repaints the canvas directly and
     never re-renders the React tree. */
  const viewRef = useRef({ scale: MIN_ZOOM, tx: 0, ty: 0 });
  const pointersRef = useRef(new Map());
  const gestureRef = useRef(null);

  function canvasPointFromClient(clientX, clientY) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };

    const rect = canvas.getBoundingClientRect();

    return {
      x: ((clientX - rect.left) / rect.width) * MAP_SIZE,
      y: ((clientY - rect.top) / rect.height) * MAP_SIZE,
    };
  }

  /* The parent may pass a fresh `pins` array on every render. Redraw only when
     the drawn content actually changes, so typing elsewhere does not repaint
     the whole canvas. */
  const signature = JSON.stringify([
    pins.map((p) => [p.x, p.y]),
    occupants.map((o) => [o.x, o.y, occupantLabels ? o.username ?? "" : ""]),
    maxPins,
    selfLabel,
    occupantLabels,
    invalidPoint ? [invalidPoint.x, invalidPoint.y] : null,
  ]);

  useEffect(() => {
    pinsRef.current = pins;
    occupantsRef.current = occupants;
    maxPinsRef.current = maxPins;
    selfLabelRef.current = selfLabel;
    occupantLabelsRef.current = occupantLabels;
    invalidRef.current = invalidPoint;

    if (lastSignatureRef.current === signature) return;

    lastSignatureRef.current = signature;
    drawRef.current?.();
  }, [
    pins,
    occupants,
    maxPins,
    selfLabel,
    occupantLabels,
    invalidPoint,
    signature,
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const ctx = canvas.getContext("2d");
    const office = findOffice();
    const postBox = new Image();
    let mounted = true;

    /* The terrain never changes, so paint it once into an offscreen canvas and
       blit it on every redraw. Only markers are repainted after that. */
    const terrain = document.createElement("canvas");
    terrain.width = MAP_SIZE;
    terrain.height = MAP_SIZE;

    const terrainCtx = terrain.getContext("2d");

    for (let px = 0; px < MAP_SIZE; px += MAP_CELL) {
      for (let py = 0; py < MAP_SIZE; py += MAP_CELL) {
        terrainCtx.fillStyle = colour(
          height(
            (px + MAP_CELL / 2) / MAP_SIZE,
            (py + MAP_CELL / 2) / MAP_SIZE,
          ),
        );
        terrainCtx.fillRect(px, py, MAP_CELL, MAP_CELL);
        terrainCtx.strokeStyle = "rgba(25, 25, 25, 0.16)";
        terrainCtx.lineWidth = 0.45;
        terrainCtx.strokeRect(px + 0.2, py + 0.2, MAP_CELL - 0.4, MAP_CELL - 0.4);
      }
    }

    /* Coalesce redraws (async loads, resize ticks, marker changes) into one
       paint per animation frame. */
    let frame = 0;

    function scheduleDraw() {
      if (frame || !mounted) return;

      frame = requestAnimationFrame(() => {
        frame = 0;
        if (mounted) draw();
      });
    }

    /* World (backing-store) coordinates → current canvas coordinates. The
       terrain and office artwork are drawn through the view transform; labels,
       dots, and marks use this so they stay a constant size while zooming. */
    function toScreen(worldX, worldY) {
      const view = viewRef.current;

      return {
        x: worldX * view.scale + view.tx,
        y: worldY * view.scale + view.ty,
      };
    }

    function label(text, x, y) {
      ctx.textAlign = "center";
      ctx.font = '16px "Irish Grover", cursive';
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#fff";
      ctx.strokeText(text, x, y);
      ctx.fillStyle = "#111";
      ctx.fillText(text, x, y);
    }

    /* A small square pixel pin, kept from the original map. */
    function pin(p, fill, text) {
      const screen = toScreen(p.x * MAP_SIZE, p.y * MAP_SIZE);
      const x = Math.round(screen.x);
      const y = Math.round(screen.y);

      ctx.fillStyle = "#111";
      ctx.fillRect(x - 8, y - 8, 16, 16);
      ctx.fillStyle = fill;
      ctx.fillRect(x - 4, y - 4, 8, 8);
      label(text, x, y + 24);
    }

    /* Marker sizes are expressed in CSS pixels and divided by the canvas
       scale, so usernames stay legible when the map is shown smaller than its
       640px backing store. */
    function markerMetrics() {
      const cssWidth = canvas.getBoundingClientRect().width;
      const scale = cssWidth > 0 ? cssWidth / MAP_SIZE : 1;

      return {
        radius: 4 / scale,
        occupantRadius: 2.4 / scale,
        font: 10 / scale,
        gap: 8 / scale,
        mark: 7 / scale,
        markLine: 3 / scale,
      };
    }

    /* One label style for the post office and usernames, sized in CSS pixels
       so it stays crisp when the canvas is scaled down. No halo. */
    function smallLabel(text, x, y, metrics, align = "center") {
      ctx.font = `${metrics.font}px Arial, sans-serif`;
      ctx.textAlign = align;
      ctx.fillStyle = "#111";
      ctx.fillText(text, x, y);
    }

    function dot(x, y, text, metrics, radius = metrics.radius) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = OCCUPANT_RED;
      ctx.fill();

      if (!text) return;

      ctx.font = `${metrics.font}px Arial, sans-serif`;
      const textWidth = ctx.measureText(text).width;
      const nearRight = x + metrics.gap + textWidth > MAP_SIZE - 2;
      const lx = nearRight ? x - metrics.gap : x + metrics.gap;
      const ly = y < metrics.font ? y + metrics.font + 2 : y - metrics.gap;

      smallLabel(text, lx, ly, metrics, nearRight ? "right" : "left");
    }

    function occupant(user, metrics) {
      const { px, py } = pointToPixel(user);
      const screen = toScreen(px + 0.5, py + 0.5);

      dot(
        screen.x,
        screen.y,
        occupantLabelsRef.current ? user.username : "",
        metrics,
        metrics.occupantRadius,
      );
    }

    /* Marks an invalid click with a red X in the clicked pixel. */
    function invalidMark(point, metrics) {
      const { px, py } = pointToPixel(point);
      const screen = toScreen(px + 0.5, py + 0.5);
      const x = screen.x;
      const y = screen.y;

      ctx.strokeStyle = OCCUPANT_RED;
      ctx.lineWidth = metrics.markLine;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x - metrics.mark, y - metrics.mark);
      ctx.lineTo(x + metrics.mark, y + metrics.mark);
      ctx.moveTo(x + metrics.mark, y - metrics.mark);
      ctx.lineTo(x - metrics.mark, y + metrics.mark);
      ctx.stroke();
      ctx.lineCap = "butt";
    }

    function draw() {
      const currentPins = pinsRef.current;
      const currentOccupants = occupantsRef.current;
      const view = viewRef.current;

      /* The whole world is translated/scaled, and pan clamping keeps it
         covering the frame. */
      ctx.save();
      ctx.setTransform(view.scale, 0, 0, view.scale, view.tx, view.ty);
      ctx.drawImage(terrain, 0, 0);
      ctx.restore();
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      if (currentPins.length === 2) {
        const first = toScreen(
          currentPins[0].x * MAP_SIZE,
          currentPins[0].y * MAP_SIZE,
        );
        const second = toScreen(
          currentPins[1].x * MAP_SIZE,
          currentPins[1].y * MAP_SIZE,
        );

        ctx.strokeStyle = "#111";
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(first.x, first.y);
        ctx.lineTo(second.x, second.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const metrics = markerMetrics();
      const officeX = office.x * MAP_SIZE;
      const officeY = office.y * MAP_SIZE;

      /* Centre the artwork itself on the office point, then put the label
         just below it. */
      if (postBox.complete && postBox.naturalWidth) {
        ctx.save();
        ctx.setTransform(view.scale, 0, 0, view.scale, view.tx, view.ty);
        ctx.drawImage(
          postBox,
          officeX - OFFICE_WIDTH / 2,
          officeY - OFFICE_HEIGHT / 2,
          OFFICE_WIDTH,
          OFFICE_HEIGHT,
        );
        ctx.restore();
      }

      const officeScreen = toScreen(officeX, officeY);

      smallLabel(
        "post office",
        officeScreen.x,
        officeScreen.y + (OFFICE_HEIGHT / 2) * view.scale + metrics.font,
        metrics,
      );

      /* Everyone's saved pixel, including this user's when they have placed
         one. In single-pin mode the own point uses the same red dot and
         username so every resident looks alike. */
      currentOccupants.forEach((user) => occupant(user, metrics));

      if (maxPinsRef.current <= 1) {
        const text = selfLabelRef.current || "You";
        currentPins.forEach((p) => {
          const { px, py } = pointToPixel(p);
          const screen = toScreen(px + 0.5, py + 0.5);

          dot(screen.x, screen.y, text, metrics);
        });
      } else {
        currentPins.forEach((p, i) =>
          pin(p, i ? "#f1dce6" : "#e8cbd9", i ? "Friend" : "You"),
        );
      }

      if (invalidRef.current) invalidMark(invalidRef.current, metrics);
    }

    drawRef.current = scheduleDraw;

    postBox.onload = scheduleDraw;
    postBox.src = POST_BOX_SRC;

    draw();

    if (document.fonts?.load) {
      document.fonts.load('16px "Irish Grover"').then(scheduleDraw, () => {});
    }

    /* CSS scales the canvas, and the labels are sized from its current width,
       so redraw whenever that width changes. */
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(scheduleDraw);

    resizeObserver?.observe(canvas);

    /* Wheel zoom anchored under the cursor. Registered natively so the page
       does not scroll while the pointer is over the map. */
    function handleWheel(event) {
      event.preventDefault();

      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const x = ((event.clientX - rect.left) / rect.width) * MAP_SIZE;
      const y = ((event.clientY - rect.top) / rect.height) * MAP_SIZE;
      const delta =
        event.deltaY *
        (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? MAP_SIZE : 1);
      const view = viewRef.current;
      const scale = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, view.scale * Math.exp(-delta * 0.0015)),
      );
      const worldX = (x - view.tx) / view.scale;
      const worldY = (y - view.ty) / view.scale;

      viewRef.current = clampView({
        scale,
        tx: x - worldX * scale,
        ty: y - worldY * scale,
      });
      scheduleDraw();
    }

    canvas.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      resizeObserver?.disconnect();
      canvas.removeEventListener("wheel", handleWheel);
      mounted = false;
      postBox.onload = null;
      drawRef.current = null;

      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };
  }, []);

  /* Turn a click/tap into a world point through the current zoom and pan. */
  function selectAt(clientX, clientY) {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const screen = canvasPointFromClient(clientX, clientY);
    const view = viewRef.current;
    const point = pointToPixel({
      x: (screen.x - view.tx) / view.scale / MAP_SIZE,
      y: (screen.y - view.ty) / view.scale / MAP_SIZE,
    });

    if (!isLand(point.x, point.y)) {
      setInvalidPoint(point);
      return;
    }

    if (isOfficePixel(point.px, point.py)) {
      setInvalidPoint(point);
      return;
    }

    const key = pixelKey(point.px, point.py);
    const taken = occupantsRef.current.some((user) => {
      const other = pointToPixel(user);
      return pixelKey(other.px, other.py) === key;
    });

    if (taken) {
      setInvalidPoint(point);
      return;
    }

    setInvalidPoint(null);

    const current = pinsRef.current;
    const next =
      maxPins <= 1 || current.length >= maxPins
        ? [point]
        : [...current, point];

    onChange?.(next);
  }

  function beginPinch() {
    const entries = [...pointersRef.current.entries()];

    if (entries.length < 2) return;

    const [[idA, a], [idB, b]] = entries;
    const pa = canvasPointFromClient(a.x, a.y);
    const pb = canvasPointFromClient(b.x, b.y);
    const midX = (pa.x + pb.x) / 2;
    const midY = (pa.y + pb.y) / 2;
    const view = viewRef.current;

    gestureRef.current = {
      kind: "pinch",
      ids: [idA, idB],
      startDist: Math.max(1, Math.hypot(pa.x - pb.x, pa.y - pb.y)),
      startScale: view.scale,
      anchorX: (midX - view.tx) / view.scale,
      anchorY: (midY - view.ty) / view.scale,
    };
  }

  function handlePointerDown(event) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    event.preventDefault();
    canvas.setPointerCapture?.(event.pointerId);
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    if (pointersRef.current.size === 1) {
      gestureRef.current = {
        kind: "drag",
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        moved: false,
      };
    } else if (pointersRef.current.size === 2) {
      beginPinch();
    }
  }

  function handlePointerMove(event) {
    const pointers = pointersRef.current;
    if (!pointers.has(event.pointerId)) return;

    pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    const gesture = gestureRef.current;
    if (!gesture) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    if (gesture.kind === "drag" && gesture.pointerId === event.pointerId) {
      if (
        !gesture.moved &&
        Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) >
          DRAG_THRESHOLD
      ) {
        gesture.moved = true;
      }

      if (gesture.moved) {
        const dx = ((event.clientX - gesture.lastX) / rect.width) * MAP_SIZE;
        const dy = ((event.clientY - gesture.lastY) / rect.height) * MAP_SIZE;
        const view = viewRef.current;

        viewRef.current = clampView({
          scale: view.scale,
          tx: view.tx + dx,
          ty: view.ty + dy,
        });
        drawRef.current?.();
      }

      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
      return;
    }

    if (gesture.kind === "pinch" && gesture.ids.includes(event.pointerId)) {
      const a = pointers.get(gesture.ids[0]);
      const b = pointers.get(gesture.ids[1]);
      if (!a || !b) return;

      const pa = canvasPointFromClient(a.x, a.y);
      const pb = canvasPointFromClient(b.x, b.y);
      const midX = (pa.x + pb.x) / 2;
      const midY = (pa.y + pb.y) / 2;
      const scale = Math.min(
        MAX_ZOOM,
        Math.max(
          MIN_ZOOM,
          gesture.startScale *
            (Math.hypot(pa.x - pb.x, pa.y - pb.y) / gesture.startDist),
        ),
      );

      viewRef.current = clampView({
        scale,
        tx: midX - gesture.anchorX * scale,
        ty: midY - gesture.anchorY * scale,
      });
      drawRef.current?.();
    }
  }

  function endPointer(event, allowSelect) {
    const gesture = gestureRef.current;
    const wasDrag =
      gesture?.kind === "drag" && gesture.pointerId === event.pointerId;
    const shouldSelect = allowSelect && wasDrag && !gesture.moved;
    const canvas = canvasRef.current;

    pointersRef.current.delete(event.pointerId);

    if (canvas?.hasPointerCapture?.(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }

    if (shouldSelect) selectAt(event.clientX, event.clientY);

    if (gesture?.kind === "pinch") {
      if (pointersRef.current.size === 1) {
        /* One finger stays down: continue as a pan without selecting. */
        const [pointerId, point] = [...pointersRef.current.entries()][0];
        gestureRef.current = {
          kind: "drag",
          pointerId,
          startX: point.x,
          startY: point.y,
          lastX: point.x,
          lastY: point.y,
          moved: true,
        };
      } else if (pointersRef.current.size >= 2) {
        beginPinch();
      } else {
        gestureRef.current = null;
      }
    } else if (wasDrag) {
      gestureRef.current = null;
    }
  }

  return (
    <canvas
      ref={canvasRef}
      className="postal-map"
      width={MAP_SIZE}
      height={MAP_SIZE}
      aria-label="Postal Clouds map. Click a patch of land to place your location. Scroll to zoom and drag to pan."
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(event) => endPointer(event, true)}
      onPointerCancel={(event) => endPointer(event, false)}
    />
  );
}

export default PostalMap;
