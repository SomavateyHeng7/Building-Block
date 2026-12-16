"use client";

import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useReactFlow, useStoreApi } from "@xyflow/react";
import { useTheme } from "next-themes";
import { useDiagramStore } from "@/lib/diagram/store";
import { freeLineEnds, straightened } from "@/lib/diagram/freeLine";
import { LINE_WEIGHTS } from "@/lib/diagram/layout/flowAdapter";
import { markShapes } from "@/lib/diagram/lineEnds";
import type { FreeLine, LineEndMark, Position, TextNodeData } from "@/lib/diagram/types";
import { useReadOnly } from "@/components/editor/shared/viewMode";
import { CommentMarker } from "./CommentMarker";
import { useRenameRequested } from "./renameRequest";

/** How wide (canvas px) the strip along a free line is that takes clicks and drags. */
const HIT_WIDTH = 14;

/**
 * A free line (Visio's Line tool): joined to nothing, drawn corner to corner across its box (`lib/diagram/freeLine.ts`).
 * Drag the line to move it; selected, drag either end dot to put that end anywhere (Shift keeps it level, upright or at
 * 45°). Double-click to write a caption on it.
 */
export function FreeLineNode({ id, data, line, selected, width, height }: {
  id: string;
  data: TextNodeData;
  line: FreeLine;
  selected: boolean;
  width: number;
  height: number;
}) {
  const readOnly = useReadOnly();
  const { resolvedTheme } = useTheme();
  const { screenToFlowPosition } = useReactFlow();
  const flowStore = useStoreApi();
  const placeFreeLine = useDiagramStore((state) => state.placeFreeLine);
  const updateNodeLabel = useDiagramStore((state) => state.updateNodeLabel);
  const [editing, setEditing] = useState(false);
  const startEditing = useCallback(() => {
    if (!readOnly) setEditing(true);
  }, [readOnly]);
  useRenameRequested(id, startEditing);

  const ends = freeLineEnds(line.start, { width, height });
  const color = selected ? "#2563eb" : (line.color ?? (resolvedTheme === "dark" ? "#a1a1aa" : "#52525b"));
  const weight = LINE_WEIGHTS[line.weight ?? "normal"];
  const paper = resolvedTheme === "dark" ? "#09090b" : "#ffffff";
  const markerId = (which: "start" | "end") => `bb-free-${id.replace(/[^\w-]/g, "_")}-${which}`;
  const scale = Math.sqrt(weight / 1.75);

  /** Where the node's box sits, in its container's coordinates, and where its container is on the canvas. */
  function frame(): { position: Position; parent: Position } {
    const state = flowStore.getState();
    const node = state.nodeLookup.get(id);
    const parent = node?.parentId ? state.nodeLookup.get(node.parentId)?.internals.positionAbsolute : undefined;
    return { position: node?.position ?? { x: 0, y: 0 }, parent: parent ?? { x: 0, y: 0 } };
  }

  /** Puts `end` where the pointer is (Shift: level, upright or at 45° from the other end), as part of drag `key`. */
  function moveEnd(end: "start" | "end", event: ReactPointerEvent<SVGCircleElement>, key: string) {
    const { position, parent } = frame();
    const pointer = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const fixed = end === "start" ? ends.end : ends.start;
    const stays = { x: position.x + fixed.x, y: position.y + fixed.y };
    const raw = { x: Math.round(pointer.x - parent.x), y: Math.round(pointer.y - parent.y) };
    const moved = event.shiftKey ? straightened(stays, raw) : raw;
    if (end === "start") placeFreeLine(id, moved, stays, { coalesceKey: key });
    else placeFreeLine(id, stays, moved, { coalesceKey: key });
  }

  const mid = { x: (ends.start.x + ends.end.x) / 2, y: (ends.start.y + ends.end.y) / 2 };
  const path = `M${ends.start.x} ${ends.start.y}L${ends.end.x} ${ends.end.y}`;

  return (
    <div className="relative h-full w-full" onDoubleClick={() => !readOnly && setEditing(true)}>
      <CommentMarker id={id} />
      <svg className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        <defs>
          {(["start", "end"] as const).map((which) => {
            const mark: LineEndMark | undefined = which === "start" ? line.startMark : line.endMark;
            if (!mark || mark === "none") return null;
            return (
              <marker
                key={which}
                id={markerId(which)}
                viewBox="-24 -12 28 24"
                refX={0}
                refY={0}
                markerWidth={28 * scale}
                markerHeight={24 * scale}
                markerUnits="userSpaceOnUse"
                orient="auto-start-reverse"
              >
                {markShapes(mark).map((shape, index) => (
                  <path
                    key={index}
                    d={shape.d}
                    fill={shape.fill === "line" ? color : shape.fill === "paper" ? paper : "none"}
                    stroke={color}
                    strokeWidth={Math.max(1.25, weight) / scale}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ))}
              </marker>
            );
          })}
        </defs>
        {/* The strip that takes clicks and drags (the box itself takes none, see `.bb-free-line`). */}
        <path className="bb-free-line-hit" d={path} stroke="transparent" strokeWidth={HIT_WIDTH} fill="none" />
        <path
          d={path}
          fill="none"
          stroke={color}
          strokeWidth={selected ? Math.max(weight + 0.75, 2.5) : weight}
          strokeDasharray={line.style === "dashed" ? `${Math.round(weight * 4)} ${Math.round(weight * 3)}` : undefined}
          strokeLinecap="round"
          markerStart={line.startMark ? `url(#${markerId("start")})` : undefined}
          markerEnd={line.endMark ? `url(#${markerId("end")})` : undefined}
        />
        {selected && !readOnly &&
          (["start", "end"] as const).map((which) => (
            <EndDot key={which} id={id} which={which} at={ends[which]} onMove={moveEnd} />
          ))}
      </svg>
      {editing ? (
        <input
          autoFocus
          aria-label="Caption"
          className="nodrag nopan bb-free-line-hit absolute w-40 -translate-x-1/2 -translate-y-1/2 rounded border border-blue-500 bg-white px-1 text-center text-[11px] outline-none dark:bg-zinc-900"
          style={{ left: mid.x, top: mid.y }}
          defaultValue={data.label}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              event.currentTarget.value = data.label;
              event.currentTarget.blur();
            }
          }}
          onBlur={(event) => {
            updateNodeLabel(id, event.target.value.trim());
            setEditing(false);
          }}
        />
      ) : (
        data.label && (
          <span
            className="bb-free-line-hit absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded border border-zinc-300 bg-white px-1.5 py-px text-[11px] font-medium text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            style={{ left: mid.x, top: mid.y }}
          >
            {data.label}
          </span>
        )
      )}
    </div>
  );
}

/** A selected free line's end: drag it to put that end anywhere. Each drag is one undo step. */
function EndDot({
  id,
  which,
  at,
  onMove,
}: {
  id: string;
  which: "start" | "end";
  at: Position;
  onMove: (end: "start" | "end", event: ReactPointerEvent<SVGCircleElement>, key: string) => void;
}) {
  const drag = useRef<string | null>(null);
  return (
    <circle
      className="bb-free-line-hit nodrag nopan"
      data-end={which}
      aria-label={which === "start" ? "Drag the start of the line" : "Drag the end of the line"}
      cx={at.x}
      cy={at.y}
      r={5}
      fill="#ffffff"
      stroke="#2563eb"
      strokeWidth={2}
      style={{ cursor: "crosshair" }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        // Unique to this drag, so two drags of the same end are two undo steps.
        drag.current = `free-line-end:${id}:${which}:${event.timeStamp}`;
      }}
      onPointerMove={(event) => {
        if (drag.current) onMove(which, event, drag.current);
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    />
  );
}
