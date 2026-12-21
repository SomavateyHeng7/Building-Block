"use client";

import { useRef, useState } from "react";
import { useStore } from "@xyflow/react";
import { useDiagramStore } from "@/lib/diagram/store";
import type { CanvasGuides } from "@/lib/diagram/types";
import { useCanvasPrefs } from "../shared/canvasPrefs";
import { useReadOnly } from "../shared/viewMode";

/** How thick the rulers are, in screen pixels. */
export const RULER = 20;

/** The distance between numbered ticks: 1, 2 or 5 × a power of ten, at least 60 screen pixels apart. */
export function rulerStep(zoom: number): { major: number; minor: number } {
  const wanted = 60 / zoom;
  const power = 10 ** Math.floor(Math.log10(wanted));
  for (const factor of [1, 2, 5, 10]) {
    const major = factor * power;
    if (major >= wanted) return { major, minor: major / (factor === 2 ? 4 : 5) };
  }
  return { major: 10 * power, minor: 2 * power };
}

interface Drag {
  axis: "x" | "y";
  /** The guide being moved (its place in the list), or none for one being pulled out of a ruler. */
  index: number | null;
  /** Where it is now, in canvas pixels; null while the pointer is over a ruler (let go there, it goes). */
  at: number | null;
}

/**
 * Rulers along the top and left of the canvas, in canvas pixels (as Visio's, they follow pan and zoom), and the
 * guide lines dragged out of them: from the top ruler a horizontal guide, from the left one a vertical guide.
 * Boxes snap to guides while dragged. Drag a guide to move it; drag it back onto a ruler, or double-click it, to
 * take it away. Guides show with the rulers off too, but aren't in exports.
 */
export default function Rulers({ guides }: { guides?: CanvasGuides }) {
  const show = useCanvasPrefs((state) => state.rulers);
  const snapToGrid = useCanvasPrefs((state) => state.snapToGrid);
  const gridSize = useCanvasPrefs((state) => state.gridSize);
  const [tx, ty, zoom] = useStore((state) => state.transform);
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const readOnly = useReadOnly();
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  const xs = guides?.x ?? [];
  const ys = guides?.y ?? [];
  if (!show && !xs.length && !ys.length && !drag) return null;

  const toScreen = (axis: "x" | "y", value: number) => (axis === "x" ? value * zoom + tx : value * zoom + ty);

  /** The canvas position under the pointer along `axis`, or null over a ruler or off the canvas. */
  function pointAt(axis: "x" | "y", event: React.PointerEvent) {
    const pane = ref.current?.getBoundingClientRect();
    if (!pane) return null;
    const x = event.clientX - pane.left;
    const y = event.clientY - pane.top;
    const overRuler = show && (x < RULER || y < RULER);
    if (overRuler || x < 0 || y < 0 || x > pane.width || y > pane.height) return null;
    const raw = axis === "x" ? (x - tx) / zoom : (y - ty) / zoom;
    return snapToGrid ? Math.round(raw / gridSize) * gridSize : Math.round(raw);
  }

  function start(event: React.PointerEvent, axis: "x" | "y", index: number | null) {
    if (readOnly || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    setDrag({ axis, index, at: index === null ? null : (axis === "x" ? xs : ys)[index] });
  }

  function move(event: React.PointerEvent) {
    if (!drag) return;
    setDrag({ ...drag, at: pointAt(drag.axis, event) });
  }

  function end() {
    if (!drag) return;
    const list = [...(drag.axis === "x" ? xs : ys)];
    if (drag.index !== null) list.splice(drag.index, 1);
    if (drag.at !== null) list.push(drag.at);
    setDrag(null);
    useDiagramStore.getState().setGuides(drag.axis === "x" ? { x: list, y: ys } : { x: xs, y: list });
  }

  function remove(axis: "x" | "y", index: number) {
    if (readOnly) return;
    const list = (axis === "x" ? xs : ys).filter((_, at) => at !== index);
    useDiagramStore.getState().setGuides(axis === "x" ? { x: list, y: ys } : { x: xs, y: list });
  }

  const handlers = { onPointerMove: move, onPointerUp: end, onPointerCancel: () => setDrag(null) };
  const line = (axis: "x" | "y", value: number, key: string, index: number | null, preview = false, moving = false) => {
    const at = toScreen(axis, value);
    if (!moving && (at < -4 || at > (axis === "x" ? width : height) + 4)) return null;
    const vertical = axis === "x";
    return (
      <div
        key={key}
        role={preview ? undefined : "separator"}
        aria-orientation={vertical ? "vertical" : "horizontal"}
        aria-label={preview ? undefined : `${vertical ? "Vertical" : "Horizontal"} guide at ${value}`}
        title={preview || readOnly ? undefined : "Drag to move; drag onto a ruler or double-click to remove"}
        className={`bb-ruler-guide nodrag nopan absolute ${preview ? "pointer-events-none" : readOnly ? "" : vertical ? "pointer-events-auto cursor-col-resize" : "pointer-events-auto cursor-row-resize"}`}
        style={vertical ? { left: at - 3, top: 0, bottom: 0, width: 7 } : { top: at - 3, left: 0, right: 0, height: 7 }}
        onPointerDown={index === null ? undefined : (event) => start(event, axis, index)}
        onDoubleClick={index === null ? undefined : () => remove(axis, index)}
        {...(index === null ? {} : handlers)}
      >
        <div
          className={`absolute ${preview ? "bg-blue-500" : "bg-sky-500/80"} ${moving ? "opacity-0" : ""}`}
          style={vertical ? { left: 3, top: 0, bottom: 0, width: 1 } : { top: 3, left: 0, right: 0, height: 1 }}
        />
      </div>
    );
  };

  const { major, minor } = rulerStep(zoom);
  const ticks = (axis: "x" | "y", length: number) => {
    const offset = axis === "x" ? tx : ty;
    const from = Math.floor(-offset / zoom / minor) * minor;
    const to = (length - offset) / zoom;
    const marks = [];
    for (let value = from; value <= to; value += minor) {
      const rounded = Math.round(value * 1000) / 1000;
      const at = rounded * zoom + offset;
      const isMajor = Math.abs(rounded / major - Math.round(rounded / major)) < 1e-6;
      marks.push(
        axis === "x" ? (
          <g key={rounded}>
            <line x1={at} x2={at} y1={isMajor ? 6 : 14} y2={RULER} />
            {isMajor && (
              <text x={at + 3} y={10} className="fill-zinc-500 stroke-none dark:fill-zinc-400" fontSize={9}>
                {rounded}
              </text>
            )}
          </g>
        ) : (
          <g key={rounded}>
            <line y1={at} y2={at} x1={isMajor ? 6 : 14} x2={RULER} />
            {isMajor && (
              <text x={10} y={at + 3} className="fill-zinc-500 stroke-none dark:fill-zinc-400" fontSize={9} transform={`rotate(-90 10 ${at + 3})`}>
                {rounded}
              </text>
            )}
          </g>
        ),
      );
    }
    return marks;
  };

  const preview = drag && drag.at !== null && line(drag.axis, drag.at, "preview", null, true);
  const ruler = "absolute select-none border-zinc-300 bg-zinc-50/95 dark:border-zinc-700 dark:bg-zinc-900/95";

  return (
    <div ref={ref} className="pointer-events-none absolute inset-0 z-[4] overflow-hidden">
      {/* The guide being moved stays (it holds the pointer) but isn't drawn: the preview is. */}
      {xs.map((value, index) => line("x", value, `x${index}`, index, false, drag?.axis === "x" && drag.index === index))}
      {ys.map((value, index) => line("y", value, `y${index}`, index, false, drag?.axis === "y" && drag.index === index))}
      {preview}
      {drag && drag.at !== null && (
        <div
          className="pointer-events-none absolute rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white dark:bg-zinc-100 dark:text-zinc-900"
          style={drag.axis === "x" ? { left: toScreen("x", drag.at) + 6, top: RULER + 6 } : { top: toScreen("y", drag.at) + 6, left: RULER + 6 }}
        >
          {drag.axis} {drag.at}
        </div>
      )}
      {show && (
        <>
          <svg
            aria-hidden
            className={`${ruler} nodrag nopan pointer-events-auto left-0 right-0 top-0 border-b stroke-zinc-400 dark:stroke-zinc-600 ${readOnly ? "" : "cursor-row-resize"}`}
            style={{ height: RULER, width: "100%" }}
            onPointerDown={(event) => start(event, "y", null)}
            {...handlers}
          >
            <title>Ruler: drag down onto the canvas for a horizontal guide</title>
            {ticks("x", width)}
          </svg>
          <svg
            aria-hidden
            className={`${ruler} nodrag nopan pointer-events-auto bottom-0 left-0 border-r stroke-zinc-400 dark:stroke-zinc-600 ${readOnly ? "" : "cursor-col-resize"}`}
            style={{ width: RULER, top: 0, height: "100%" }}
            onPointerDown={(event) => start(event, "x", null)}
            {...handlers}
          >
            <title>Ruler: drag right onto the canvas for a vertical guide</title>
            {ticks("y", height)}
          </svg>
          <div className={`${ruler} left-0 top-0 border-b border-r`} style={{ width: RULER, height: RULER }} />
        </>
      )}
    </div>
  );
}
