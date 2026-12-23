"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { BaseEdge, EdgeLabelRenderer, EdgeText, Position as Side, useReactFlow, useStore, useStoreApi, type EdgeProps } from "@xyflow/react";
import { EdgeCommentMarker } from "../nodes/CommentMarker";
import { connectionPath, type EdgeMarks, type FlowEdge, type FlowNode } from "@/lib/diagram/layout/flowAdapter";
import { markShapes } from "@/lib/diagram/lineEnds";
import { moveMiddleRun, pathBlocked, roundedPath, routeAround, samplePath } from "@/lib/diagram/layout/avoid";
import { findGlue, type Glue } from "@/lib/diagram/layout/glue";
import { glueBoxes, gluedLine, type GluedLine } from "./glueTargets";
import { applyEndRuns, applyRuns, followRun, lineShapeKey, movableRuns, runsBetween, runsFit, snapRun, stepCorners } from "@/lib/diagram/layout/runs";
import { getActiveSection, selectedEdgeIdsOf, useDiagramStore } from "@/lib/diagram/store";
import { suggestConnectionSides } from "@/lib/diagram/layout/layout";
import { useHoppedPath } from "./drawnLines";
import { boxesNear, componentBoxes, NEAR_LINE, nextComponent, readBoxes } from "./componentBoxes";
import { GRAB_HOLES_ID } from "./GrabHoles";
import { clearOfCaption } from "./handlePlacement";
import type { ComponentProps } from "react";
import { connectionSuggestions } from "@/lib/diagram/features/levelTools";
import type { ConnectionSide, Position } from "@/lib/diagram/types";
import { useReadOnly } from "@/components/editor/shared/viewMode";
import { stopEditingEdge, useEdgeEditing } from "./edgeEditing";
import { useSplice } from "./splice";
import { distanceToPiece, setGroupDrag, useGroupDrag, type GroupDrag } from "./groupDrag";

const CAPTION_FIELD =
  "nodrag nopan w-32 min-w-0 rounded border border-zinc-300 bg-white px-1.5 py-1 text-xs text-zinc-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 pointer-coarse:text-base dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

/**
 * Typing a connection's caption right on the line: what flows, then the protocol. Enter (or clicking away) keeps
 * it as one undo step; Esc leaves it as it was. Tab moves between the two.
 */
function CaptionEditor({ id, x, y }: { id: string; x: number; y: number }) {
  const edge = useDiagramStore((state) => getActiveSection(state.diagram).edges?.find((candidate) => candidate.id === id));
  const diagram = useDiagramStore((state) => state.diagram);
  const protocols = useMemo(() => connectionSuggestions(diagram).protocols, [diagram]);
  const updateConnection = useDiagramStore((state) => state.updateConnection);
  const [label, setLabel] = useState(edge?.label ?? "");
  const [protocol, setProtocol] = useState(edge?.protocol ?? "");
  const card = useRef<HTMLFormElement>(null);
  const done = useRef(false);
  // Screen-sized at any zoom: zoomed out on a big diagram, a canvas-sized editor would be too small to type in.
  const zoom = useStore((state) => state.transform[2]);

  // Kept inside the canvas: a line near the edge of a phone screen would otherwise put half the editor off it.
  // The nudge is in screen pixels, set as CSS variables so React's own transform stays as it is.
  useLayoutEffect(() => {
    const form = card.current;
    const pane = form?.closest(".react-flow")?.getBoundingClientRect();
    if (!form || !pane) return;
    form.style.setProperty("--bb-dx", "0px");
    form.style.setProperty("--bb-dy", "0px");
    const box = form.getBoundingClientRect();
    const MARGIN = 8;
    const nudge = (start: number, size: number, min: number, max: number) =>
      size > max - min - 2 * MARGIN ? min + MARGIN - start : Math.max(min + MARGIN - start, Math.min(0, max - MARGIN - (start + size)));
    form.style.setProperty("--bb-dx", `${nudge(box.left, box.width, pane.left, pane.right)}px`);
    form.style.setProperty("--bb-dy", `${nudge(box.top, box.height, pane.top, pane.bottom)}px`);
  }, [x, y, zoom]);

  function finish(keep: boolean) {
    if (done.current) return;
    done.current = true;
    if (keep && edge && (label !== (edge.label ?? "") || protocol !== (edge.protocol ?? ""))) {
      updateConnection(id, { label, protocol }, { ownStep: true });
    }
    stopEditingEdge();
  }

  return (
    <form
      ref={card}
      className="nodrag nopan absolute z-10 flex items-center gap-1 rounded-md border border-blue-500 bg-white p-1 shadow-lg dark:bg-zinc-950"
      style={{
        transform: `translate(${x}px, ${y}px) scale(${1 / zoom}) translate(-50%, -50%) translate(var(--bb-dx, 0px), var(--bb-dy, 0px))`,
        transformOrigin: "0 0",
        pointerEvents: "all",
      }}
      onSubmit={(event) => {
        event.preventDefault();
        finish(true);
      }}
      onKeyDown={(event) => {
        // The canvas's own keys (Delete, arrows, shortcuts) stay out of the way while typing.
        event.stopPropagation();
        if (event.key === "Escape") finish(false);
      }}
      onBlur={(event) => {
        if (!card.current?.contains(event.relatedTarget as Node | null)) finish(true);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <input
        aria-label="What flows"
        placeholder="What flows"
        autoFocus
        className={CAPTION_FIELD}
        value={label}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setLabel(event.target.value)}
      />
      <input
        aria-label="Protocol or technology"
        placeholder="Protocol"
        list="canvas-protocol-suggestions"
        className={`${CAPTION_FIELD} w-24`}
        value={protocol}
        onChange={(event) => setProtocol(event.target.value)}
      />
      <datalist id="canvas-protocol-suggestions">
        {protocols.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
      {/* Enter submits; the button is for touch, where there's no Enter key to hand. */}
      <button
        type="submit"
        aria-label="Done"
        title="Done (Enter)"
        className="flex h-7 w-7 min-h-0 items-center justify-center rounded bg-blue-600 text-xs font-bold text-white hover:bg-blue-700"
      >
        ✓
      </button>
    </form>
  );
}

/** Whole pixels, like every other move on the canvas, so a line's middle can be put exactly where it's wanted. */
const snap = (value: number) => Math.round(value);

/**
 * Lines that went around a component last time they were drawn, by id. Such a line goes back to its usual path only
 * once that path clears the components by `ROUTE_KEEP` (canvas px), so a box dragged along the edge of a line doesn't
 * flip it between the two routes pixel by pixel.
 */
const routedLines = new Set<string>();
const ROUTE_KEEP = 12;

/** How far (screen px) the pointer must move before pressing on a line becomes dragging it, so a click still just selects. */
const DRAG_THRESHOLD = 3;

/** The way out of a box through `side`. */
function outward(side: Side): Position {
  if (side === Side.Left) return { x: -1, y: 0 };
  if (side === Side.Right) return { x: 1, y: 0 };
  if (side === Side.Top) return { x: 0, y: -1 };
  return { x: 0, y: 1 };
}

/** Half a handle's size on screen, kept between a handle and the caption. */
const HANDLE_ROOM = 12;

/**
 * Above the lines (whose layers React Flow stacks at 1 and up) and the boxes, so a selected line's handles can always
 * be grabbed: its own grab strips would otherwise cover them.
 */
const HANDLE_Z = 1001;
/** How far out from the box (screen px) an end's handle sits, so it isn't under the box's own dot. */
const END_HANDLE_OUT = 10;

/**
 * What a dragged end would join if let go now (`findGlue`): a box's dot, a point on its edge, or the box itself
 * (then both ends go to the sides that face each other), with the line as it will then be drawn.
 */
interface EndCatch {
  nodeId: string;
  kind: Glue["kind"];
  side: ConnectionSide | null;
  /** Where along `side` it joins, 0–1, when it isn't the middle (Visio's glue to shape geometry). */
  along?: number;
  line: GluedLine;
}

/** An end of a line being dragged to another box or side. */
interface EndDrag {
  end: "source" | "target";
  pointer: Position;
  caught: EndCatch | null;
}

/** A run of a line that can be dragged: the first, the last, or one in between (`k`: its place in `runs`). */
interface RunHandle {
  index: number;
  k: number;
  which: "first" | "inner" | "last";
  axis: "x" | "y";
  /** Where its bar goes, and the run as drawn. */
  at: Position;
  from: Position;
  to: Position;
}

/** How close (screen px) a dragged run must come to something to line up with it. */
const SNAP_REACH = 6;
/** How far (canvas px) around a line a component can be and still be something its runs line up with. */
const SNAP_NEAR = 160;

type LineDrag = (
  | {
      kind: "run";
      screen: Position;
      start: Position;
      moving: boolean;
      handle: RunHandle;
      /** The run's place across itself, and its offset, when the drag began; what it snaps to. */
      origin: number;
      offset: number;
      targets: number[];
      runs: number[];
      endRuns: [number, number];
    }
  | { kind: "bend"; screen: Position; start: Position; moving: boolean; bend: Position }
  | { kind: "label"; screen: Position; start: Position; moving: boolean; offset: Position }
  | { kind: "end"; screen: Position; start: Position; moving: boolean; end: "source" | "target" }
) & {
  /** Set when several lines are selected and move together: the key their edits are recorded under. */
  group?: string;
};

// Each drag of several lines together gets its own undo key.
let groupDrags = 0;
const nextGroupKey = (id: string) => `lines:${id}:${++groupDrags}`;

/**
 * The line itself, with a hop wherever it crosses another line and is the one that hops (`layout/hops.ts`).
 * `corners` is the line's corners as JSON (points along it for a curve, which is hopped over but doesn't hop).
 */
/** A box's size as "width×height", so a line only redraws when the size of a box it joins changes. */
function boxSize(node: { measured: { width?: number; height?: number } } | undefined): string {
  return node ? `${node.measured.width ?? 0}x${node.measured.height ?? 0}` : "0x0";
}

/** How far from its side's middle an end glued `at` (0–1) along the side is drawn. */
function alongSide(side: Side, at: number, size: string): Position {
  const [width, height] = size.split("x").map(Number);
  return side === "top" || side === "bottom" ? { x: (at - 0.5) * width, y: 0 } : { x: 0, y: (at - 0.5) * height };
}

/**
 * The marks at a line's ends that React Flow's arrows can't draw (crow's foot, diamonds, a hollow triangle, a
 * circle), as SVG markers of this line's own, so each takes the line's colour. Drawn tip-first at the box's side.
 */
function LineEndMarkers({ id, marks }: { id: string; marks: EdgeMarks }) {
  const stroke = Math.max(1.25, marks.width) / marks.scale;
  return (
    <defs>
      {(["start", "end"] as const).map((which) => {
        const mark = marks[which];
        if (!mark) return null;
        return (
          <marker
            key={which}
            id={endMarkerId(id, which)}
            viewBox="-24 -12 28 24"
            refX={0}
            refY={0}
            markerWidth={28 * marks.scale}
            markerHeight={24 * marks.scale}
            markerUnits="userSpaceOnUse"
            orient="auto-start-reverse"
          >
            {markShapes(mark).map((shape, index) => (
              <path
                key={index}
                d={shape.d}
                fill={shape.fill === "line" ? marks.color : shape.fill === "paper" ? marks.paper : "none"}
                stroke={marks.color}
                strokeWidth={stroke}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
          </marker>
        );
      })}
    </defs>
  );
}

function endMarkerId(id: string, which: "start" | "end"): string {
  return `bb-end-${id.replace(/[^\w-]/g, "_")}-${which}`;
}

function HoppedEdge({
  id,
  corners,
  radius,
  hops,
  path,
  ...props
}: ComponentProps<typeof BaseEdge> & { id: string; corners: string; radius: number; hops: boolean }) {
  const hopped = useHoppedPath(id, corners, radius, hops);
  return <BaseEdge {...props} path={hopped || path} />;
}

/**
 * A connection: right-angled, curved or straight. As in Visio, pressing on a run of the line and dragging moves that
 * run (a line without runs moves its middle). Selected, it also shows a bar on each run (or a dot), and a dot at
 * each end to drag onto another box; double-clicking a bar or the dot puts the line back. Double-clicking the line
 * types its caption.
 */
function ConnectionEdgeComponent({
  id,
  data,
  selected,
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition,
  source,
  target,
  sourceHandleId,
  targetHandleId,
  ...props
}: EdgeProps<FlowEdge>) {
  const readOnly = useReadOnly();
  const updateConnection = useDiagramStore((state) => state.updateConnection);
  const setSelectedEdge = useDiagramStore((state) => state.setSelectedEdge);
  const { screenToFlowPosition } = useReactFlow();
  const drag = useRef<LineDrag | null>(null);
  const reconnectConnection = useDiagramStore((state) => state.reconnectConnection);
  const [endDrag, setEndDrag] = useState<EndDrag | null>(null);
  // Only while it's still the selected connection: clicking elsewhere, or another view, ends it.
  const editing = useEdgeEditing((state) => state.id === id) && !!selected && !readOnly;
  // The level React Flow draws this line at (lines joining boxes in containers are raised with them), for its caption.
  const layer = useStore((state) => {
    const z = (nodeId: string) => {
      const node = state.nodeLookup.get(nodeId);
      return node?.parentId ? node.internals.z : 0;
    };
    return (state.edgeLookup.get(id)?.zIndex ?? 0) + Math.max(z(source), z(target));
  });

  const bend = data?.bend;
  const storedRuns = data?.runs;
  const runsShape = data?.runsShape;
  const shape = data?.shape ?? "step";
  // Lines that would lie on top of each other are drawn side by side (see parallelShifts); an end glued to a point
  // along its side is drawn there instead.
  const sourceAt = data?.sourceAt;
  const targetAt = data?.targetAt;
  const sourceBox = useStore((state) => boxSize(state.nodeLookup.get(source)));
  const targetBox = useStore((state) => boxSize(state.nodeLookup.get(target)));
  const spread = data?.shift;
  const shift = useMemo(() => {
    if (sourceAt === undefined && targetAt === undefined) return spread;
    return {
      source: sourceAt === undefined ? (spread?.source ?? { x: 0, y: 0 }) : alongSide(sourcePosition, sourceAt, sourceBox),
      target: targetAt === undefined ? (spread?.target ?? { x: 0, y: 0 }) : alongSide(targetPosition, targetAt, targetBox),
    };
  }, [spread, sourceAt, targetAt, sourcePosition, targetPosition, sourceBox, targetBox]);
  const flowStore = useStoreApi();
  // A component being dragged to go in a line isn't gone around (or it could never be dropped on one), and the
  // line it would go in is highlighted.
  const passing = useSplice((state) => state.dragging);
  // Only the components near this line: a line redraws (and re-routes) when one of those moves, not when any does.
  const nearby = useStore((state) =>
    boxesNear(
      state.nodes as FlowNode[],
      {
        left: Math.min(sourceX, targetX) - NEAR_LINE,
        top: Math.min(sourceY, targetY) - NEAR_LINE,
        right: Math.max(sourceX, targetX) + NEAR_LINE,
        bottom: Math.max(sourceY, targetY) + NEAR_LINE,
      },
      [source, target, passing],
    ),
  );
  const splicing = useSplice((state) => state.edgeId === id);
  const storedEndRuns = data?.endRuns;
  const labelOffset = data?.labelOffset;
  const zoom = useStore((state) => state.transform[2]);
  /**
   * `base` is the line's corners before anything was moved by hand, for lines drawn in runs (right-angled, or
   * routed around components); `points` the corners with the inner runs moved; `drawn` the corners as drawn, with
   * the first and last runs moved too, and `at` where each run of `points` starts in it. Curved and straight lines
   * have none of these.
   */
  const { path, labelX, labelY, base, points, drawn, fits, lineKey } = useMemo(() => {
    const ends = {
      sourceX: sourceX + (shift?.source.x ?? 0),
      sourceY: sourceY + (shift?.source.y ?? 0),
      sourcePosition,
      targetX: targetX + (shift?.target.x ?? 0),
      targetY: targetY + (shift?.target.y ?? 0),
      targetPosition,
    };
    const plain = (line: { path: string; labelX: number; labelY: number }) => ({ ...line, base: null, points: null, drawn: null, fits: false, lineKey: "" });
    // A straight line stays straight.
    if (shape === "straight") return plain(connectionPath(ends, shape, bend));
    // Any other line whose usual path would cross a component goes around it: in right angles, or with soft corners
    // when it's a curved line. Decided on the usual path, without anything moved by hand, so moving a run of a
    // routed line moves that line rather than switching back to the usual one.
    const usual = connectionPath(ends, shape);
    const obstacles = readBoxes(nearby);
    // Going around already: it keeps doing so until its usual path is clearly free (see `routedLines`).
    const blocked = pathBlocked(samplePath(usual.path), obstacles, routedLines.has(id), ROUTE_KEEP);
    const route =
      blocked
        ? routeAround(
            {
              source: { x: ends.sourceX, y: ends.sourceY },
              sourceSide: sourcePosition as ConnectionSide,
              target: { x: ends.targetX, y: ends.targetY },
              targetSide: targetPosition as ConnectionSide,
            },
            obstacles,
          )
        : null;
    if (route) routedLines.add(id);
    else routedLines.delete(id);
    const lined = route ?? (shape === "step" ? stepCorners(usual.path) : null);
    if (!lined) return plain(connectionPath(ends, shape, bend));
    // Runs moved by hand apply only to the shape of line they were made for; otherwise it's drawn as usual.
    const lineKey = lineShapeKey(lined);
    const fits = runsFit(lined, storedRuns, runsShape);
    const runs = fits ? storedRuns : undefined;
    const endRuns = fits ? storedEndRuns : undefined;
    const radius = shape === "curved" ? 28 : 5;

    // The inner runs: moved by hand (the label goes in the middle of the middle run), or a routed line perhaps with
    // an older single bend (which moves its middle run), or a right-angled line as React Flow draws it.
    let inner: { points: Position[]; path?: string; labelX: number; labelY: number };
    if (runs?.length && movableRuns(lined).length) {
      const moved = applyRuns(lined, runs);
      const { label } = moveMiddleRun(moved);
      inner = { points: moved, labelX: label.x, labelY: label.y };
    } else if (route) {
      const moved = moveMiddleRun(route, bend);
      inner = { points: moved.points, labelX: moved.label.x, labelY: moved.label.y };
    } else {
      const line = bend ? connectionPath(ends, shape, bend) : usual;
      inner = { points: stepCorners(line.path), path: line.path, labelX: line.labelX, labelY: line.labelY };
    }
    // Then the first and last runs, moved off their boxes.
    const out = applyEndRuns(inner.points, endRuns);
    if (out.points.length !== inner.points.length) {
      // The caption stays where it was on its run, which may have moved with it.
      const label = followRun(inner.points, { x: inner.labelX, y: inner.labelY }, out);
      return { path: roundedPath(out.points, radius).path, labelX: label.x, labelY: label.y, base: lined, points: inner.points, drawn: out, fits, lineKey };
    }
    return {
      path: inner.path ?? roundedPath(inner.points, radius).path,
      labelX: inner.labelX,
      labelY: inner.labelY,
      base: lined,
      points: inner.points,
      drawn: out,
      fits,
      lineKey,
    };
  }, [id, sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, shift, shape, bend, storedRuns, storedEndRuns, runsShape, nearby]);
  // A deleted line's note goes with it.
  useEffect(() => () => void routedLines.delete(id), [id]);
  // What's drawn: the moved runs when they fit the line as it's routed now.
  const runs = fits ? storedRuns : undefined;
  const endRuns = fits ? storedEndRuns : undefined;

  // Every line is shared so lines can hop where they cross (`HoppedEdge`): by its corners, or, for a curve, by
  // points along it. Curves are only hopped over.
  const corners = useMemo(() => JSON.stringify(drawn ? drawn.points : samplePath(path)), [drawn, path]);
  const hops = !!drawn || shape === "straight";
  const cornerRadius = drawn ? (shape === "curved" ? 28 : 5) : 0;

  // The caption: in the middle of the line, or where it was dragged to.
  const captionX = labelX + (labelOffset?.x ?? 0);
  const captionY = labelY + (labelOffset?.y ?? 0);

  // The caption's box, roughly (its text isn't measured), with room for a handle: bars keep out of it so the caption
  // can still be grabbed on a selected line.
  const caption = props.label
    ? { x: captionX, y: captionY, halfWidth: String(props.label).length * 3.2 + 8 + HANDLE_ROOM / zoom, halfHeight: 10 + HANDLE_ROOM / zoom }
    : null;

  // Every run of the line gets a handle (as in Visio), unless the line has an older bend that can't be read as moved
  // runs (then the single dot moves it, as before). Lines without runs (curved, straight) get the dot.
  const startRuns = base && points ? (runs ?? runsBetween(base, points)) : null;
  const inner = base ? movableRuns(base) : [];
  const handles: RunHandle[] =
    base && points && drawn && startRuns && points.length === base.length
      ? points.slice(1).map((_, index) => {
          const from = drawn.points[drawn.at[index]];
          const to = drawn.points[drawn.at[index] + 1];
          const axis: "x" | "y" = Math.abs(from.y - to.y) < 0.01 ? "y" : "x";
          const at = clearOfCaption(from, to, caption);
          const which: RunHandle["which"] = index === 0 ? "first" : index === points.length - 2 ? "last" : "inner";
          return { index, k: which === "inner" ? inner.indexOf(index) : -1, which, axis, at, from, to };
        })
      : [];

  // The dot sits just above the label so it doesn't cover the text.
  const dotY = props.label && !labelOffset ? labelY - 20 : labelY;

  /**
   * Dragging a line, from its bars and dot or (as in Visio) from the line itself: a run moves across itself, a line
   * without runs moves its middle. Pressing on the line selects it; it only moves once the pointer has moved a little.
   * A run snaps to the line's other runs and ends, its own first place and the centres of components (Alt: no snap).
   */
  function startDrag(event: ReactPointerEvent<Element>, handle: RunHandle | null) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const screen = { x: event.clientX, y: event.clientY };
    const start = screenToFlowPosition(screen);
    if (handle && base && drawn) {
      const from = startRuns ?? [];
      const { axis } = handle;
      const offset = handle.which === "inner" ? (from[handle.k] ?? 0) : handle.which === "first" ? (endRuns?.[0] ?? 0) : (endRuns?.[1] ?? 0);
      const origin = handle.from[axis];
      const own = new Set([drawn.at[handle.index], drawn.at[handle.index] + 1]);
      // Components near the line only: on a big canvas, far-off boxes would make the run catch on things nobody meant.
      const xs = drawn.points.map((point) => point.x);
      const ys = drawn.points.map((point) => point.y);
      const near = { x: Math.min(...xs) - SNAP_NEAR, y: Math.min(...ys) - SNAP_NEAR, right: Math.max(...xs) + SNAP_NEAR, bottom: Math.max(...ys) + SNAP_NEAR };
      const boxes = [...componentBoxes(flowStore.getState().nodes as FlowNode[])].filter(
        ([nodeId, box]) =>
          nodeId === source ||
          nodeId === target ||
          (box.x < near.right && box.x + box.width > near.x && box.y < near.bottom && box.y + box.height > near.y),
      );
      const targets = [
        origin - offset,
        ...drawn.points.flatMap((point, n) => (own.has(n) ? [] : [point[axis]])),
        ...boxes.map(([, box]) => (axis === "x" ? box.x + box.width / 2 : box.y + box.height / 2)),
      ];
      drag.current = {
        kind: "run",
        screen,
        start,
        moving: false,
        handle,
        origin,
        offset,
        targets,
        runs: inner.map((_, n) => from[n] ?? 0),
        endRuns: [endRuns?.[0] ?? 0, endRuns?.[1] ?? 0],
      };
    } else {
      drag.current = { kind: "bend", screen, start, moving: false, bend: bend ?? { x: 0, y: 0 } };
    }
  }

  function moveDrag(event: ReactPointerEvent<Element>) {
    const current = drag.current;
    if (!current) return;
    if (!current.moving) {
      if (Math.hypot(event.clientX - current.screen.x, event.clientY - current.screen.y) < DRAG_THRESHOLD) return;
      current.moving = true;
      if (!selected) setSelectedEdge(id);
      // One of several selected lines: the others move with it (see `groupDrag.ts`).
      const together = selectedEdgeIdsOf(useDiagramStore.getState());
      if (selected && together.length > 1 && together.includes(id) && (current.kind === "run" || current.kind === "bend")) {
        current.group = nextGroupKey(id);
        setGroupDrag({
          leader: id,
          key: current.group,
          start: current.start,
          axis: current.kind === "run" ? current.handle.axis : null,
          delta: { x: 0, y: 0 },
        });
      }
    }
    const together = current.group ? { coalesceKey: current.group } : undefined;
    const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    if (current.kind === "end") {
      setEndDrag({ end: current.end, pointer: point, caught: catchEnd(point, current.end) });
      return;
    }
    if (current.kind === "label") {
      // Back on the line's middle within a few pixels, so it can be put back by eye.
      const reach = SNAP_REACH / zoom;
      let next = { x: snap(current.offset.x + point.x - current.start.x), y: snap(current.offset.y + point.y - current.start.y) };
      if (!event.altKey && Math.hypot(next.x, next.y) <= reach) next = { x: 0, y: 0 };
      if (next.x !== (labelOffset?.x ?? 0) || next.y !== (labelOffset?.y ?? 0)) {
        updateConnection(id, { labelOffset: next.x || next.y ? next : undefined });
      }
      return;
    }
    if (current.kind === "run") {
      const { handle } = current;
      const wanted = current.origin + point[handle.axis] - current.start[handle.axis];
      const landed = event.altKey ? wanted : snapRun(wanted, current.targets, SNAP_REACH / zoom);
      const offset = snap(current.offset + landed - current.origin);
      setOffset(handle, offset, current.runs, current.endRuns, together);
      if (current.group) shareDelta(current.group, { x: 0, y: 0, [handle.axis]: offset - current.offset });
      return;
    }
    const next = {
      x: snap(current.bend.x + point.x - current.start.x),
      y: snap(current.bend.y + point.y - current.start.y),
    };
    if (next.x !== bend?.x || next.y !== bend?.y) {
      updateConnection(id, { bend: next.x || next.y ? next : undefined }, together);
    }
    if (current.group) shareDelta(current.group, { x: next.x - current.bend.x, y: next.y - current.bend.y });
  }

  function shareDelta(key: string, delta: Position) {
    const shared = useGroupDrag.getState().drag;
    if (shared?.key === key && (shared.delta.x !== delta.x || shared.delta.y !== delta.y)) setGroupDrag({ ...shared, delta });
  }

  function finishDrag() {
    const current = drag.current;
    drag.current = null;
    if (current?.group) setGroupDrag(null);
    if (current?.kind === "end") {
      if (current.moving && endDrag?.caught) finishEnd(current.end, endDrag.caught);
      setEndDrag(null);
    }
  }

  /** Starts dragging the caption, when the press is on it. */
  function startLabelDrag(event: ReactPointerEvent<SVGSVGElement>) {
    if (!draggable || event.button !== 0 || !(event.target as Element).closest(".react-flow__edge-textwrapper")) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const screen = { x: event.clientX, y: event.clientY };
    drag.current = { kind: "label", screen, start: screenToFlowPosition(screen), moving: false, offset: labelOffset ?? { x: 0, y: 0 } };
  }

  /** Starts dragging an end of the line, to another box or side. */
  function startEndDrag(event: ReactPointerEvent<Element>, end: "source" | "target") {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const screen = { x: event.clientX, y: event.clientY };
    drag.current = { kind: "end", screen, start: screenToFlowPosition(screen), moving: false, end };
  }

  /**
   * What a dragged end would join where the pointer is, Visio's way (`findGlue`): a dot only when the pointer is on
   * it, a point of an edge when it's on the edge, the box when it's inside it; otherwise nothing, and the end just
   * follows the pointer. Never the box at the line's other end, nor a text box. `point` is in canvas coordinates.
   */
  function catchEnd(point: Position, end: "source" | "target"): EndCatch | null {
    const fixed = end === "source" ? target : source;
    const { nodeLookup } = flowStore.getState();
    const boxes = glueBoxes(nodeLookup, [fixed]);
    const glue = findGlue(point, boxes, zoom);
    if (!glue) return null;
    const fixedNode = nodeLookup.get(fixed);
    const [fixedBox] = fixedNode ? glueBoxes(new Map([[fixed, fixedNode]])) : [];
    const line = gluedLine(glue, boxes, fixedBox, end);
    return line ? { nodeId: glue.nodeId, kind: glue.kind, side: glue.side, ...(glue.along !== undefined ? { along: glue.along } : {}), line } : null;
  }

  /** Moves the end to what it caught: onto that dot, or, dropped on a box, onto the sides that face each other. */
  function finishEnd(end: "source" | "target", caught: Pick<EndCatch, "nodeId" | "side" | "along">) {
    const nextSource = end === "source" ? caught.nodeId : source;
    const nextTarget = end === "target" ? caught.nodeId : target;
    const kept = {
      sourceSide: (sourceHandleId ?? undefined) as ConnectionSide | undefined,
      targetSide: (targetHandleId ?? undefined) as ConnectionSide | undefined,
    };
    // Dropped on a box, both ends go to the facing sides' middles; on a side, the other end stays where it joins.
    const sides = !caught.side
      ? suggestConnectionSides(getActiveSection(useDiagramStore.getState().diagram).nodes, nextSource, nextTarget)
      : end === "source"
        ? { ...kept, sourceSide: caught.side, sourceAt: caught.along, targetAt: data?.targetAt }
        : { ...kept, targetSide: caught.side, sourceAt: data?.sourceAt, targetAt: caught.along };
    const unchanged =
      nextSource === source &&
      nextTarget === target &&
      sides.sourceSide === kept.sourceSide &&
      sides.targetSide === kept.targetSide &&
      ("sourceAt" in sides ? sides.sourceAt === data?.sourceAt && sides.targetAt === data?.targetAt : !data?.sourceAt && !data?.targetAt);
    if (!unchanged) reconnectConnection(id, { source: nextSource, target: nextTarget, ...sides });
  }

  /**
   * Puts a run `offset` from where it's drawn by default, given the line's other offsets. Both lists are written with
   * the shape of line they're for (`runsShape`), so offsets kept from another shape can't come back over them.
   */
  function setOffset(handle: RunHandle, offset: number, inners: number[], ends: [number, number], options?: { coalesceKey: string }) {
    const nextRuns = [...inners];
    const nextEnds: [number, number] = [...ends];
    if (handle.which === "inner") nextRuns[handle.k] = offset;
    else nextEnds[handle.which === "first" ? 0 : 1] = offset;
    const sameRuns = nextRuns.every((value, n) => value === (runs?.[n] ?? 0)) && (runs?.length ?? 0) <= nextRuns.length;
    const sameEnds = nextEnds[0] === (endRuns?.[0] ?? 0) && nextEnds[1] === (endRuns?.[1] ?? 0);
    if (sameRuns && sameEnds && !bend && (fits || (!nextRuns.some(Boolean) && !nextEnds.some(Boolean)))) return;
    const anyRuns = nextRuns.some(Boolean);
    const anyEnds = nextEnds.some(Boolean);
    updateConnection(
      id,
      {
        runs: anyRuns ? nextRuns : undefined,
        endRuns: anyEnds ? nextEnds : undefined,
        runsShape: anyRuns || anyEnds ? lineKey : undefined,
        bend: undefined,
      },
      options,
    );
  }

  /**
   * A focused end dot moves its end with the arrow keys: round its box (↑ to the top side, → to the right, and so
   * on), or with Alt to the next component that way, joined on the sides that face each other.
   */
  function moveEndSide(event: ReactKeyboardEvent<Element>, end: "source" | "target") {
    const sides: Record<string, ConnectionSide> = { ArrowUp: "top", ArrowRight: "right", ArrowDown: "bottom", ArrowLeft: "left" };
    const side = sides[event.key];
    if (!side) return;
    event.preventDefault();
    event.stopPropagation();
    const own = end === "source" ? source : target;
    if (!event.altKey) {
      finishEnd(end, { nodeId: own, side });
      return;
    }
    const boxes = componentBoxes(flowStore.getState().nodes as FlowNode[]);
    const next = nextComponent(boxes, own, end === "source" ? target : source, side);
    if (next) finishEnd(end, { nodeId: next, side: null });
  }

  /** A focused bar moves its run with the arrow keys across it: 1 px, or 10 with Shift, like a box. */
  function nudge(event: ReactKeyboardEvent<Element>, handle: RunHandle) {
    const keys = handle.axis === "y" ? { ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1 };
    const direction = keys[event.key as keyof typeof keys];
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    const inners = inner.map((_, n) => startRuns?.[n] ?? 0);
    const ends: [number, number] = [endRuns?.[0] ?? 0, endRuns?.[1] ?? 0];
    const current = handle.which === "inner" ? inners[handle.k] : ends[handle.which === "first" ? 0 : 1];
    setOffset(handle, current + direction * (event.shiftKey ? 10 : 1), inners, ends);
  }

  const draggable = !readOnly && !editing;

  // Moving with another selected line that's being dragged (`groupDrag.ts`): this line's run nearest where that drag
  // started, running the same way, moves as far; a line without runs moves its middle.
  const following = useRef<
    | { key: string; kind: "run"; handle: RunHandle; offset: number; runs: number[]; endRuns: [number, number] }
    | { key: string; kind: "bend"; bend: Position }
    | { key: string; kind: "none" }
    | null
  >(null);
  const follow = useRef<(shared: GroupDrag | null) => void>(() => {});
  useLayoutEffect(() => {
    follow.current = (shared) => {
      if (!shared || shared.leader === id || !selected || readOnly) {
        following.current = null;
        return;
      }
      let state = following.current;
      if (state?.key !== shared.key) {
        const candidates = handles.filter((handle) => !shared.axis || handle.axis === shared.axis);
        const nearest = candidates
          .map((handle) => ({ handle, gap: distanceToPiece(shared.start, handle.from, handle.to) }))
          .sort((a, b) => a.gap - b.gap)[0]?.handle;
        if (nearest && startRuns) {
          const offset = nearest.which === "inner" ? (startRuns[nearest.k] ?? 0) : (endRuns?.[nearest.which === "first" ? 0 : 1] ?? 0);
          state = {
            key: shared.key,
            kind: "run",
            handle: nearest,
            offset,
            runs: inner.map((_, n) => startRuns[n] ?? 0),
            endRuns: [endRuns?.[0] ?? 0, endRuns?.[1] ?? 0],
          };
        } else if (!handles.length) {
          state = { key: shared.key, kind: "bend", bend: bend ?? { x: 0, y: 0 } };
        } else {
          state = { key: shared.key, kind: "none" };
        }
        following.current = state;
      }
      const options = { coalesceKey: shared.key };
      if (state.kind === "run") {
        setOffset(state.handle, snap(state.offset + shared.delta[state.handle.axis]), state.runs, state.endRuns, options);
      } else if (state.kind === "bend") {
        const next = { x: snap(state.bend.x + shared.delta.x), y: snap(state.bend.y + shared.delta.y) };
        if (next.x !== bend?.x || next.y !== bend?.y) updateConnection(id, { bend: next.x || next.y ? next : undefined }, options);
      }
    };
  });
  useEffect(() => useGroupDrag.subscribe((state) => follow.current(state.drag)), []);
  // The two ends as drawn (lines side by side included), where they can be dragged onto another box or side.
  const lineEnds = [
    { end: "source" as const, x: sourceX + (shift?.source.x ?? 0), y: sourceY + (shift?.source.y ?? 0), out: outward(sourcePosition) },
    { end: "target" as const, x: targetX + (shift?.target.x ?? 0), y: targetY + (shift?.target.y ?? 0), out: outward(targetPosition) },
  ];
  // Handles keep their size on screen at any zoom, so they're as easy to hit zoomed out as in.
  const handleScale = `scale(${1 / zoom})`;
  // While an end is dragged, the line it will become: from the end that stays to the dot or box it would join.
  const preview = (() => {
    if (!endDrag) return null;
    const caught = endDrag.caught?.line;
    // Shape glue moves the other end too, onto the side facing the box, as letting go will.
    const fixed = caught?.fixed?.at ?? lineEnds[endDrag.end === "source" ? 1 : 0];
    const free = caught?.free.at ?? endDrag.pointer;
    const freeSide = caught?.free.side ? (caught.free.side as Side) : endDrag.end === "source" ? sourcePosition : targetPosition;
    const fixedSide = caught?.fixed ? (caught.fixed.side as Side) : endDrag.end === "source" ? targetPosition : sourcePosition;
    const ends =
      endDrag.end === "source"
        ? { sourceX: free.x, sourceY: free.y, sourcePosition: freeSide, targetX: fixed.x, targetY: fixed.y, targetPosition: fixedSide }
        : { sourceX: fixed.x, sourceY: fixed.y, sourcePosition: fixedSide, targetX: free.x, targetY: free.y, targetPosition: freeSide };
    return { path: connectionPath(ends, shape).path, caught: endDrag.caught, free, box: caught?.box };
  })();

  return (
    <>
      {/* Grab the line itself to move it: each movable run, or the whole line when it has none. Drawn under the
          caption, so the caption can be grabbed too; they take the clicks the line would. */}
      {/* With a hole wherever a component is (`GrabHoles`): a line over a box doesn't take presses meant for it. */}
      <g clipPath={draggable ? `url(#${GRAB_HOLES_ID})` : undefined}>
      {draggable &&
        (handles.length > 0
          ? handles.map((handle) => (
              <path
                key={handle.index}
                className="bb-line-grab nodrag nopan"
                d={`M ${handle.from.x},${handle.from.y} L ${handle.to.x},${handle.to.y}`}
                style={{ cursor: handle.axis === "y" ? "ns-resize" : "ew-resize" }}
                onPointerDown={(event) => startDrag(event, handle)}
                onPointerMove={moveDrag}
                onPointerUp={finishDrag}
                onPointerCancel={finishDrag}
              />
            ))
          : (
              <path
                className="bb-line-grab nodrag nopan"
                d={path}
                style={{ cursor: "move" }}
                onPointerDown={(event) => startDrag(event, null)}
                onPointerMove={moveDrag}
                onPointerUp={finishDrag}
                onPointerCancel={finishDrag}
              />
            ))}
      </g>
      {data?.marks && <LineEndMarkers id={id} marks={data.marks} />}
      <g className={draggable ? "bb-caption-movable" : undefined} style={endDrag ? { opacity: 0.3 } : undefined}>
      <HoppedEdge
        id={id}
        corners={corners}
        radius={cornerRadius}
        hops={hops}
        path={path}
        markerStart={data?.marks?.start ? `url(#${endMarkerId(id, "start")})` : props.markerStart}
        markerEnd={data?.marks?.end ? `url(#${endMarkerId(id, "end")})` : props.markerEnd}
        style={splicing ? { ...props.style, stroke: "#2563eb", strokeWidth: 3.5 } : props.style}
        interactionWidth={draggable ? 0 : props.interactionWidth}
      />
      </g>
      {/* The caption is drawn in the label layer, above every line at its level: in the line's own layer, a line
          drawn later would cross it and take the clicks meant for it. Events still reach this line (React passes
          them up through the portal), so clicking, double-clicking and right-clicking it act on this line. */}
      {props.label && !editing && (
        <EdgeLabelRenderer>
          <div className={`bb-caption-layer nodrag nopan${data?.flow ? ` bb-flow-${data.flow}` : ""}`} style={{ zIndex: layer }}>
            <svg
              className={draggable ? "bb-caption-movable" : undefined}
              style={endDrag ? { opacity: 0.3 } : undefined}
              onPointerDown={startLabelDrag}
              onPointerMove={moveDrag}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
            >
              <EdgeText
                x={captionX}
                y={captionY}
                label={props.label}
                labelStyle={props.labelStyle}
                labelShowBg={props.labelShowBg}
                labelBgStyle={props.labelBgStyle}
                labelBgPadding={props.labelBgPadding}
                labelBgBorderRadius={props.labelBgBorderRadius}
              />
            </svg>
          </div>
        </EdgeLabelRenderer>
      )}
      {preview && (
        <g className="bb-end-preview" aria-hidden>
          {/* The box it would glue to, outlined as Visio does: the whole box for shape glue, with a point for the rest. */}
          {preview.box && (
            <rect
              x={preview.box.x - 3 / zoom}
              y={preview.box.y - 3 / zoom}
              width={preview.box.width + 6 / zoom}
              height={preview.box.height + 6 / zoom}
              rx={4 / zoom}
              fill="none"
              stroke="#2563eb"
              strokeWidth={(preview.caught?.kind === "shape" ? 2.5 : 1.5) / zoom}
              strokeDasharray={preview.caught?.kind === "shape" ? undefined : `${4 / zoom} ${3 / zoom}`}
            />
          )}
          <path d={preview.path} fill="none" stroke="#2563eb" strokeWidth={2} strokeDasharray={preview.caught ? undefined : "6 4"} />
          {preview.caught && preview.caught.kind !== "shape" && (
            <rect
              x={preview.free.x - 4.5 / zoom}
              y={preview.free.y - 4.5 / zoom}
              width={9 / zoom}
              height={9 / zoom}
              fill="#2563eb"
              stroke="#ffffff"
              strokeWidth={1.5 / zoom}
            />
          )}
        </g>
      )}
      <EdgeCommentMarker id={id} x={captionX} y={captionY} />
      {editing && (
        <EdgeLabelRenderer>
          <CaptionEditor id={id} x={captionX} y={captionY} />
        </EdgeLabelRenderer>
      )}
      {/* Selected, both ends show a dot (mouse, pen or touch): drag one onto another box or side to move that end. */}
      {selected && draggable && (
        <EdgeLabelRenderer>
          {lineEnds.map(({ end, x, y, out }) => (
            <button
              key={end}
              type="button"
              title="Drag onto another component, or one of its dots, to move this end; arrow keys move it to another side, Alt and arrow keys to the next component"
              aria-label={`${end === "source" ? "Move the start of the line" : "Move the end of the line"} (arrow keys: to that side of its component; Alt and arrow keys: to the next component that way)`}
              className="bb-line-end nodrag nopan absolute flex h-6 w-6 min-h-0 cursor-move touch-none items-center justify-center rounded-full"
              style={{
                transform: `translate(${x + (out.x * END_HANDLE_OUT) / zoom}px, ${y + (out.y * END_HANDLE_OUT) / zoom}px) ${handleScale} translate(-50%, -50%)`,
                transformOrigin: "0 0",
                pointerEvents: "all",
                zIndex: HANDLE_Z,
                opacity: endDrag?.end === end ? 0 : 1,
              }}
              onPointerDown={(event) => startEndDrag(event, end)}
              onKeyDown={(event) => moveEndSide(event, end)}
              onPointerMove={moveDrag}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
            >
              <span aria-hidden className="block h-3 w-3 rounded-full border-2 bg-white shadow" style={{ borderColor: "#2563eb" }} />
            </button>
          ))}
        </EdgeLabelRenderer>
      )}
      {selected && !readOnly && !editing && handles.length > 0 && (
        <EdgeLabelRenderer>
          {handles.map((handle) => {
            const { index, axis, at } = handle;
            return (
            <button
              key={index}
              type="button"
              title="Drag to move this part of the line (Alt: without snapping), or use the arrow keys; double-click to put the line back"
              aria-label={`Move part ${index + 1} of the line (arrow keys ${axis === "y" ? "up and down" : "left and right"})`}
              className={`bb-bend nodrag nopan absolute flex h-6 w-6 min-h-0 touch-none items-center justify-center ${axis === "y" ? "cursor-ns-resize" : "cursor-ew-resize"}`}
              style={{ transform: `translate(${at.x}px, ${at.y}px) ${handleScale} translate(-50%, -50%)`, transformOrigin: "0 0", pointerEvents: "all", zIndex: HANDLE_Z }}
              onPointerDown={(event) => startDrag(event, handle)}
              onPointerMove={moveDrag}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
              onKeyDown={(event) => nudge(event, handle)}
              onDoubleClick={(event) => {
                event.stopPropagation();
                updateConnection(id, { runs: undefined, bend: undefined, endRuns: undefined, runsShape: undefined, labelOffset: undefined });
              }}
            >
              {/* A short bar along the run: it moves across it. */}
              <span
                aria-hidden
                className={`block rounded-full border-2 border-white shadow dark:border-zinc-900 ${axis === "y" ? "h-2.5 w-4" : "h-4 w-2.5"}`}
                style={{ backgroundColor: "#2563eb" }}
              />
            </button>
            );
          })}
        </EdgeLabelRenderer>
      )}
      {selected && !readOnly && !editing && handles.length === 0 && (
        <EdgeLabelRenderer>
          <button
            type="button"
            title="Drag to move the line; double-click to put it back"
            aria-label="Move the line"
            className="bb-bend nodrag nopan absolute flex h-6 w-6 min-h-0 cursor-move touch-none items-center justify-center rounded-full"
            style={{ transform: `translate(${labelX}px, ${dotY}px) ${handleScale} translate(-50%, -50%)`, transformOrigin: "0 0", pointerEvents: "all", zIndex: HANDLE_Z }}
            onPointerDown={(event) => startDrag(event, null)}
            onPointerMove={moveDrag}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onDoubleClick={(event) => {
              event.stopPropagation();
              updateConnection(id, { bend: undefined, endRuns: undefined, runsShape: undefined, labelOffset: undefined });
            }}
          >
            <span
              aria-hidden
              className="block h-3 w-3 rounded-full border-2 border-white shadow dark:border-zinc-900"
              style={{ backgroundColor: "#2563eb" }}
            />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export default memo(ConnectionEdgeComponent);
