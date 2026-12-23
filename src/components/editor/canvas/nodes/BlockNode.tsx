"use client";

import { linkedPlaces } from "@/lib/diagram/features/linkedViews";
import { useShiftHeld } from "../../shared/shiftKey";
import { memo, useCallback, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Handle, NodeResizer, Position, useReactFlow, type Node, type NodeProps } from "@xyflow/react";
import { iconLook } from "@/lib/diagram/features/customIcons";
import { shapeInfo } from "@/lib/diagram/shapes";
import { LABEL_PAD, OUTSIDE_LABEL_WIDTH, labelPlaceInfo, placeLabelAt } from "@/lib/diagram/layout/labelPlace";
import { MIN_NODE_SIZE } from "@/lib/diagram/layout/layout";
import { defaultLabel, tidyName } from "@/lib/diagram/factory";
import { readableTextOn } from "@/lib/diagram/palette";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import type { BlockNodeData, ConnectionSide, LabelPlace, Position as Point } from "@/lib/diagram/types";
import { showDetails } from "@/components/editor/shared/detailsPanel";
import { CommentMarker } from "./CommentMarker";
import { useReadOnly } from "@/components/editor/shared/viewMode";
import { useRenameRequested } from "./renameRequest";
import { useIsFlowchart } from "../flowchartView";

export type BlockFlowNode = Node<BlockNodeData, "block">;

export const SIDES = [
  { id: "top", position: Position.Top },
  { id: "right", position: Position.Right },
  { id: "bottom", position: Position.Bottom },
  { id: "left", position: Position.Left },
] as const;

const FLEX_PLACE = { start: "flex-start", middle: "center", end: "flex-end" } as const;
const TEXT_ALIGN = { start: "left", middle: "center", end: "right" } as const;

/** A name beside the shape, `LABEL_GAP` (8px) off that side. */
const OUTSIDE_LABEL: Record<ConnectionSide, CSSProperties> = {
  top: { left: "50%", bottom: "calc(100% + 8px)", transform: "translateX(-50%)", maxWidth: `max(100%, ${OUTSIDE_LABEL_WIDTH}px)`, textAlign: "center" },
  bottom: { left: "50%", top: "calc(100% + 8px)", transform: "translateX(-50%)", maxWidth: `max(100%, ${OUTSIDE_LABEL_WIDTH}px)`, textAlign: "center" },
  left: { right: "calc(100% + 8px)", top: "50%", transform: "translateY(-50%)", maxWidth: OUTSIDE_LABEL_WIDTH },
  right: { left: "calc(100% + 8px)", top: "50%", transform: "translateY(-50%)", maxWidth: OUTSIDE_LABEL_WIDTH },
};

function BlockNodeComponent({ id, data, selected }: NodeProps<BlockFlowNode>) {
  const updateNodeLabel = useDiagramStore((state) => state.updateNodeLabel);
  const legend = useDiagramStore((state) => state.diagram.legend);
  const showTechnology = useDiagramStore((state) => state.diagram.showTechnology !== false);
  const readOnly = useReadOnly();
  // Shift+resize keeps the proportions, as in Visio.
  const keepRatio = useShiftHeld((state) => state.held);
  const [editing, setEditing] = useState(false);
  // Escape leaves the name as it was; the blur that follows must not save what was typed.
  const cancelled = useRef(false);
  // The right-click menu's Rename, or F2, opens it as double-clicking does.
  const startEditing = useCallback(() => {
    if (readOnly) return;
    cancelled.current = false;
    setEditing(true);
  }, [readOnly]);
  useRenameRequested(id, startEditing);

  const entry = legend.find((candidate) => candidate.key === data.colorKey);
  const entryColor = entry?.color;
  const color = entryColor ?? "#ffffff";
  const customIcons = useDiagramStore((state) => state.diagram.icons);
  const icon = iconLook(data.icon, customIcons);
  const shape = data.shape ?? "process";
  const outline = selected ? "#2563eb" : (data.outlineColor ?? "rgba(0,0,0,0.25)");
  // Dashed marks a component with no legend category, unless its outline was chosen.
  const dashed = (data.outlineStyle ?? (entryColor ? "solid" : "dashed")) === "dashed";
  const corners = shape === "terminal" ? "rounded-full px-3" : "rounded";
  // Quick-add arrows offer a decision too on a flowchart tab (one with flowchart shapes on it).
  const flowchart = useIsFlowchart();
  const info = shapeInfo(shape);
  // Shapes other than a box or pill are an SVG outline behind the label, inset so the text stays inside.
  const drawn = !!info.path;

  // Where the name goes (Visio's text block): in the middle, or anywhere in or beside the shape.
  const place = labelPlaceInfo(data.labelPlace);
  const { outside } = place;
  const offset = data.labelOffset;
  const placed = place.value !== "center" && !outside;
  const labelRef = useRef<HTMLDivElement>(null);
  const alone = useDiagramStore((state) => state.selectedNodeIds.length === 1);
  const padX = (width: number) => (drawn ? (info.inset / 100) * width : shape === "terminal" ? 12 : placed ? LABEL_PAD : 0);

  return (
    <div
      className={`relative flex h-full w-full text-xs font-medium ${drawn ? "" : `border ${corners}`}`}
      title={data.description ?? (entryColor ? undefined : "No legend category assigned")}
      style={{
        backgroundColor: drawn ? undefined : color,
        alignItems: FLEX_PLACE[place.y],
        justifyContent: FLEX_PLACE[place.x],
        paddingBlock: placed ? LABEL_PAD : undefined,
        paddingInline: drawn ? `${info.inset}%` : placed && shape !== "terminal" ? LABEL_PAD : undefined,
        borderColor: outline,
        borderStyle: dashed ? "dashed" : "solid",
        borderWidth: !drawn && data.outlineColor && !selected ? 2 : undefined,
        color: data.textColor ?? readableTextOn(color),
        fontSize: data.fontSize,
        fontWeight: data.bold ? 700 : undefined,
        fontStyle: data.italic ? "italic" : undefined,
      }}
      onDoubleClick={() => {
        if (readOnly) return;
        cancelled.current = false;
        setEditing(true);
      }}
    >
      {/* The shape's outline behind the label (a diamond's corners are where its connection dots are). */}
      {info.path && (
        <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
          {/* Turned about the middle; the label stays upright. */}
          <g transform={data.rotation ? `rotate(${data.rotation} 50 50)` : undefined}>
            <path
              d={info.path}
              fill={color}
              stroke={outline}
              strokeWidth={selected || data.outlineColor ? 2 : 1}
              strokeDasharray={dashed ? "4 3" : undefined}
              vectorEffect="non-scaling-stroke"
            />
            {info.detail && <path d={info.detail} fill="none" stroke={outline} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
          </g>
        </svg>
      )}
      {!readOnly && <QuickAdd id={id} flowchart={flowchart} labelSide={outside} />}
      {/* Corner squares and edge strips resize; the round dots in the middle of each side draw connections. */}
      <NodeResizer
        keepAspectRatio={keepRatio} minWidth={MIN_NODE_SIZE.block.width} minHeight={MIN_NODE_SIZE.block.height} isVisible={selected && !readOnly} />
      {/* Every side starts and ends connections (the canvas uses loose connection mode). */}
      {SIDES.map((side) => (
        <Handle key={side.id} id={side.id} type="source" position={side.position} className="bb-handle" title="Drag to draw a connection" />
      ))}
      {/* Colour alone says nothing to a screen reader, so the category is said in words. */}
      {entry && <span className="sr-only">Category: {entry.label}</span>}
      {data.notes && <NotesMarker id={id} notes={data.notes} />}
      <CommentMarker id={id} />
      {data.detail?.nodes.length ? <DetailBadge id={id} count={data.detail.nodes.length} /> : null}
      {data.ref && <LinkedBadge linkRef={data.ref} />}
      <div
        ref={labelRef}
        className={`bb-label ${outside ? `bb-label-outside absolute w-max ${data.textColor ? "" : "text-zinc-900 dark:text-zinc-100"}` : `relative flex max-h-full min-w-0 max-w-full ${editing ? "w-full" : ""}`}`}
        style={{ ...(outside ? OUTSIDE_LABEL[outside] : {}), textAlign: TEXT_ALIGN[place.x], translate: offset ? `${offset.x}px ${offset.y}px` : undefined }}
      >
        {editing ? (
          // A name can take several lines (Shift+Enter), as Visio's shape text can; Enter finishes.
          <textarea
            autoFocus
            rows={1}
            aria-label="Name"
            className="nodrag nopan field-sizing-content max-h-full w-full resize-none overflow-hidden bg-transparent px-1 leading-tight outline-none [text-align:inherit]"
            defaultValue={data.label}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={(event) => {
              const name = tidyName(event.target.value);
              if (!cancelled.current) updateNodeLabel(id, name || defaultLabel("block"));
              setEditing(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.blur();
              }
              if (event.key === "Escape") {
                cancelled.current = true;
                event.currentTarget.blur();
              }
            }}
          />
        ) : (
          <span className="flex min-w-0 items-center gap-1.5 px-1">
            {icon?.path && <ComponentIcon path={icon.path} label={icon.label} />}
            {/* A data address, so there is nothing for the framework's image loader to optimise. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {icon?.image && <img src={icon.image} alt={icon.label} draggable={false} className="h-5 w-5 shrink-0 object-contain" />}
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="whitespace-pre-line">{data.label}</span>
              {showTechnology && data.technology && (
                <span className="text-[10px] font-normal">[{data.technology}]</span>
              )}
            </span>
          </span>
        )}
        {selected && alone && !readOnly && !editing && (
          <LabelHandle id={id} place={place.value} offset={offset} padX={padX} label={labelRef} />
        )}
      </div>
    </div>
  );
}

/** How near (in screen pixels) a dragged name is to a place before it goes exactly there. */
const LABEL_SNAP = 6;

/**
 * Visio's yellow control handle: dragging it moves the name, in the shape or out beside it (dragging the name itself
 * moves the component). It settles on a place when near one; Alt puts it exactly where the pointer is. Double-click
 * puts the name back in the middle. The details panel's Text position does the same from the keyboard.
 */
function LabelHandle({
  id,
  place,
  offset,
  padX,
  label,
}: {
  id: string;
  place: LabelPlace;
  offset?: Point;
  padX: (width: number) => number;
  label: RefObject<HTMLDivElement | null>;
}) {
  const updateBlockStyle = useDiagramStore((state) => state.updateBlockStyle);
  const { getZoom } = useReactFlow();
  /** Where the pointer went down on the screen, and the name's middle then, from the shape's corner. */
  const drag = useRef<{ screen: Point; centre: Point; moved: boolean } | null>(null);

  /** The shape's and the name's boxes, in canvas pixels. */
  const measure = () => {
    const shape = label.current?.closest(".react-flow__node")?.getBoundingClientRect();
    const name = label.current?.getBoundingClientRect();
    if (!shape || !name) return null;
    const zoom = getZoom();
    return {
      zoom,
      box: { width: shape.width / zoom, height: shape.height / zoom },
      name: { width: name.width / zoom, height: name.height / zoom },
      centre: { x: (name.left + name.width / 2 - shape.left) / zoom, y: (name.top + name.height / 2 - shape.top) / zoom },
    };
  };

  // Under a name near or below a side's connection dot, else over it: always at its left end, off the dots.
  const under = place.startsWith("top") || place === "outside-bottom";
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label="Move the name"
      title="Drag to move the name (Alt: no snapping). Double-click to put it back in the middle."
      className={`bb-label-handle nodrag nopan absolute -left-1 z-10 h-2.5 min-h-0 w-2.5 rotate-45 cursor-move touch-none border border-amber-700 bg-yellow-300 shadow-sm after:absolute after:-inset-1.5 hover:bg-yellow-400 ${under ? "-bottom-2" : "-top-2"}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        const at = measure();
        if (!at) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { screen: { x: event.clientX, y: event.clientY }, centre: at.centre, moved: false };
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current) return;
        const by = { x: event.clientX - current.screen.x, y: event.clientY - current.screen.y };
        if (!current.moved && Math.hypot(by.x, by.y) < 3) return;
        current.moved = true;
        const at = measure();
        if (!at) return;
        const centre = { x: current.centre.x + by.x / at.zoom, y: current.centre.y + by.y / at.zoom };
        const next = placeLabelAt(centre, at.box, at.name, { padX: padX(at.box.width), snap: event.altKey ? 0 : LABEL_SNAP / at.zoom });
        if ((next.labelPlace ?? "center") === place && next.labelOffset?.x === offset?.x && next.labelOffset?.y === offset?.y) return;
        updateBlockStyle([id], next);
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => {
        event.stopPropagation();
        updateBlockStyle([id], { labelPlace: undefined, labelOffset: undefined });
      }}
    />
  );
}

const QUICK_ARROWS = [
  { side: "top", className: "left-1/2 -top-7 -translate-x-1/2", rotate: -90 },
  { side: "right", className: "top-1/2 -right-7 -translate-y-1/2", rotate: 0 },
  { side: "bottom", className: "left-1/2 -bottom-7 -translate-x-1/2", rotate: 90 },
  { side: "left", className: "top-1/2 -left-7 -translate-y-1/2", rotate: 180 },
] as const;

/** How far (in screen pixels) an arrow must be dragged before it draws a line instead of being a click. */
const DRAG_START = 6;

interface ArrowDrag {
  side: ConnectionSide;
  from: { x: number; y: number };
  to: { x: number; y: number };
  moved: boolean;
}

/**
 * Quick-add arrows, as in Visio (AutoConnect) and draw.io: on a hovered or selected component, a blue arrow off each
 * side. Clicking one adds the same kind of shape that way, lined up and connected (`addConnectedBlock`); on a
 * flowchart, Shift-click adds a decision instead. Dragging one onto another component connects the two; dropping
 * it anywhere else adds the new one there, inside the container it lands in. A side with the name beside it
 * (`labelSide`) has none: the arrow would cover the name.
 */
function QuickAdd({ id, flowchart, labelSide }: { id: string; flowchart: boolean; labelSide?: ConnectionSide }) {
  const addConnectedBlock = useDiagramStore((state) => state.addConnectedBlock);
  const addConnection = useDiagramStore((state) => state.addConnection);
  const { screenToFlowPosition } = useReactFlow();
  const [drag, setDrag] = useState<ArrowDrag | null>(null);
  // A drag ends in a click on the arrow too; that click mustn't add a shape as well.
  const dragged = useRef(false);

  const finish = (current: ArrowDrag, point: { x: number; y: number }) => {
    // The box under the pointer, other than this one (the top-most first, so a component wins over its container).
    const under = document
      .elementsFromPoint(point.x, point.y)
      .map((element) => element.closest<HTMLElement>(".react-flow__node"))
      .find((element) => element && element.dataset.id !== id);
    const targetId = under?.dataset.id;
    const target = targetId
      ? getActiveSection(useDiagramStore.getState().diagram).nodes.find((node) => node.id === targetId)
      : undefined;
    if (target?.type === "block") {
      addConnection({ source: id, target: target.id });
      return;
    }
    // Over a container, or the canvas: a new component goes where it was dropped.
    if (target || document.elementsFromPoint(point.x, point.y).some((element) => element.closest(".react-flow__pane"))) {
      addConnectedBlock(id, current.side, undefined, screenToFlowPosition(point));
    }
  };

  return (
    <>
      {QUICK_ARROWS.filter((arrow) => arrow.side !== labelSide).map(({ side, className, rotate }) => {
        const where = side === "top" ? "above" : side === "bottom" ? "below" : `to the ${side}`;
        return (
          <button
            key={side}
            type="button"
            title={`Add a connected ${flowchart ? "shape" : "component"} ${where}${flowchart ? " (Shift: a decision)" : ""}, or drag onto another to connect`}
            aria-label={`Add a connected ${flowchart ? "shape" : "component"} ${where}`}
            className={`bb-quick-add nodrag nopan absolute z-10 flex h-5 w-5 min-h-0 touch-none items-center justify-center rounded-full text-[#29b6f2] hover:scale-125 hover:text-[#1a8fd1] ${drag?.side === side ? "bb-quick-add-dragging" : ""} ${className}`}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              const box = event.currentTarget.getBoundingClientRect();
              const from = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
              dragged.current = false;
              setDrag({ side, from, to: { x: event.clientX, y: event.clientY }, moved: false });
            }}
            onPointerMove={(event) => {
              if (!drag || drag.side !== side) return;
              const to = { x: event.clientX, y: event.clientY };
              const moved = drag.moved || Math.hypot(to.x - drag.from.x, to.y - drag.from.y) > DRAG_START;
              setDrag({ ...drag, to, moved });
            }}
            onPointerUp={(event) => {
              if (!drag || drag.side !== side) return;
              setDrag(null);
              if (!drag.moved) return;
              dragged.current = true;
              finish(drag, { x: event.clientX, y: event.clientY });
            }}
            onPointerCancel={() => setDrag(null)}
            onClick={(event) => {
              event.stopPropagation();
              if (dragged.current) {
                dragged.current = false;
                return;
              }
              addConnectedBlock(id, side, flowchart && event.shiftKey ? "decision" : undefined);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <svg viewBox="0 0 20 20" className="h-4 w-4" style={{ transform: `rotate(${rotate}deg)` }} aria-hidden>
              <path d="M3 7h8V3l7 7-7 7v-4H3z" fill="currentColor" fillOpacity={0.75} />
            </svg>
          </button>
        );
      })}
      {/* The line being drawn, on top of everything (in screen pixels, so it needn't follow the canvas zoom). */}
      {drag?.moved &&
        createPortal(
          <svg aria-hidden className="pointer-events-none fixed inset-0 z-50 h-full w-full">
            <line x1={drag.from.x} y1={drag.from.y} x2={drag.to.x} y2={drag.to.y} stroke="#29b6f2" strokeWidth={2} strokeDasharray="6 4" />
            <circle cx={drag.to.x} cy={drag.to.y} r={4} fill="#29b6f2" />
          </svg>,
          document.body,
        )}
    </>
  );
}

/** The component's built-in icon, in the label's colour so it reads on any category colour. */
export function ComponentIcon({ path, label, className = "h-4 w-4 shrink-0" }: { path: string; label?: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {label && <title>{label}</title>}
      <path d={path} />
    </svg>
  );
}

/**
 * Corner mark on a component shown in more than one view (one component, many views), with how many. Its details
 * panel lists them. Editing only: pictures leave it out.
 */
function LinkedBadge({ linkRef }: { linkRef: string }) {
  const views = useDiagramStore((state) => linkedPlaces(state.diagram).get(linkRef)?.length ?? 0);
  if (views < 2) return null;
  return (
    <span
      title={`Shown in ${views} views: its name and details are the same in all of them`}
      className="bb-linked-badge pointer-events-auto absolute -bottom-2 -left-2 flex h-4 min-h-0 items-center gap-0.5 rounded-full border border-white bg-violet-600 px-1.5 text-[9px] font-bold leading-none text-white shadow-sm dark:border-zinc-900"
    >
      <svg aria-hidden viewBox="0 0 24 24" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
        <path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
      </svg>
      {views}
      <span className="sr-only"> views show this component</span>
    </span>
  );
}

/** Corner badge on a component that has an internal design (L2); clicking it opens that design. */
function DetailBadge({ id, count }: { id: string; count: number }) {
  const openDetail = useDiagramStore((state) => state.openDetail);
  const label = `Open internal design (${count} item${count === 1 ? "" : "s"})`;
  return (
    <button
      type="button"
      title={`${label}. Or select the component and press Ctrl/⌘ + Enter.`}
      aria-label={label}
      className="nodrag nopan absolute -bottom-2 -right-2 flex h-4 min-h-0 items-center gap-0.5 rounded-full border border-white bg-blue-600 px-1.5 text-[9px] font-bold leading-none text-white shadow-sm hover:bg-blue-700 dark:border-zinc-900"
      onClick={(event) => {
        event.stopPropagation();
        openDetail(id);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      L2
    </button>
  );
}

/** Starters for a line of notes (see NotesField); a line starting with one is tagged in the notes card. */
export const NOTE_KINDS = ["Assumption", "Risk", "Open question", "Decision"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export const NOTES_FIELD_ID = "bb-notes-field";

const NOTE_KIND_STYLES: Record<NoteKind, string> = {
  Assumption: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  Risk: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  "Open question": "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  Decision: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
};

/** Room above the badge for the card; with less, it opens below instead of going off screen. */
const CARD_ROOM = 160;

/** Notes line by line, with "Risk:"-style starts shown as tags (the notes card and the view sheet). */
export function NoteLines({ notes }: { notes: string }) {
  return (
    <div className="flex flex-col gap-0.5 whitespace-pre-wrap break-words">
      {notes.split("\n").map((line, index) => (
        <NoteLine key={index} line={line} />
      ))}
    </div>
  );
}

/** One line of notes, with a "Risk:"-style start shown as a tag. */
function NoteLine({ line }: { line: string }) {
  const kind = NOTE_KINDS.find((candidate) => line.toLowerCase().startsWith(`${candidate.toLowerCase()}:`));
  if (!kind) return <div className="min-h-[1lh]">{line}</div>;
  return (
    <div>
      <span className={`mr-1 rounded px-1 py-px text-[10px] font-semibold ${NOTE_KIND_STYLES[kind]}`}>{kind}</span>
      {line.slice(kind.length + 1).trim()}
    </div>
  );
}

/**
 * Corner badge telling the SA this node has notes. Hovering or focusing it shows them in a card; clicking it
 * selects the node and puts the cursor in its Notes field (in view mode, it pins the card open instead).
 */
export function NotesMarker({ id, notes }: { id: string; notes: string }) {
  const readOnly = useReadOnly();
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [pinned, setPinned] = useState(false);
  const open = (event: { currentTarget: Element }) => setAnchor(event.currentTarget.getBoundingClientRect());
  const close = () => {
    if (!pinned) setAnchor(null);
  };
  const below = anchor ? anchor.top < CARD_ROOM : false;

  return (
    <>
      <button
        type="button"
        aria-label={readOnly ? "Show notes" : "Edit notes"}
        aria-expanded={!!anchor}
        onMouseEnter={open}
        onMouseLeave={close}
        onFocus={open}
        onBlur={() => {
          setPinned(false);
          setAnchor(null);
        }}
        onClick={(event) => {
          event.stopPropagation();
          if (readOnly) {
            setPinned((value) => !value);
            open(event);
            return;
          }
          setAnchor(null);
          useDiagramStore.getState().setSelection([id]);
          // Opens the panel if it's a closed drawer or collapsed, then puts the cursor in this node's Notes.
          showDetails(NOTES_FIELD_ID);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        className="nodrag nopan absolute -right-2 -top-2 flex h-5 w-5 min-h-0 items-center justify-center rounded-full border-2 border-white bg-amber-400 text-amber-950 shadow-sm transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-zinc-900"
      >
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 4h14v11l-5 5H5zM14 20v-5h5M9 9h6M9 13h3" />
        </svg>
      </button>
      {anchor &&
        createPortal(
          <div
            role="tooltip"
            className={`bb-notes-tooltip ${below ? "bb-notes-tooltip-below" : ""} pointer-events-none fixed z-[1000] w-max max-w-xs rounded-lg border border-zinc-200 bg-white/95 px-3 py-2 text-left text-xs font-normal leading-relaxed text-zinc-700 shadow-xl ring-1 ring-black/5 backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-200`}
            style={{ left: anchor.left + anchor.width / 2, top: below ? anchor.bottom + 8 : anchor.top - 8 }}
          >
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-amber-600 dark:text-amber-400">
              Notes
            </div>
            <NoteLines notes={notes} />
            {!readOnly && <div className="mt-1.5 text-[10px] text-zinc-400">Click the badge to edit</div>}
          </div>,
          document.body,
        )}
    </>
  );
}

export default memo(BlockNodeComponent);

