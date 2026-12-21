"use client";

import { hiddenIds } from "@/lib/diagram/features/layers";
import { boxOf, freeSpot, snapToGrid } from "@/lib/diagram/layout/guides";
import { useCanvasPrefs } from "./shared/canvasPrefs";
import { useReactFlow } from "@xyflow/react";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { absolutePosition, nextSlotInContainer } from "@/lib/diagram/layout/layout";
import { ALL_SHAPES, BASIC_SHAPES, SHAPES, type ShapeInfo } from "@/lib/diagram/shapes";
import { useRegisterCommands } from "./shared/commands";
import { NEW_LINE_SIZE } from "@/lib/diagram/freeLine";
import type { BlockColorKey, BlockShape } from "@/lib/diagram/types";
import { Icon } from "./shared/Icon";
import PanelToggle from "./panels/PanelToggle";

export const PALETTE_DATA_FORMAT = "application/building-block-node";

const HEADING_TEXT = "flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-zinc-500";
const HEADING = `mb-2 ${HEADING_TEXT}`;
const KBD =
  "rounded border border-zinc-200 px-1.5 font-mono text-[10px] font-medium normal-case text-zinc-400 dark:border-zinc-700";
const ITEM =
  "group flex cursor-grab items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-sm text-zinc-700 transition-colors hover:border-zinc-200 hover:bg-zinc-50 focus-visible:border-zinc-300 focus-visible:outline-none active:cursor-grabbing pointer-coarse:py-2.5 dark:text-zinc-200 dark:hover:border-zinc-800 dark:hover:bg-zinc-900";
const GRIP = "h-4 w-4 shrink-0 text-zinc-300 opacity-0 transition-opacity group-hover:opacity-100 dark:text-zinc-600";

export type PaletteDragPayload =
  | { kind: "container" }
  | { kind: "text" }
  | { kind: "legend" }
  | { kind: "line" }
  | { kind: "block"; colorKey: string }
  | { kind: "shape"; shape: BlockShape };

function startDrag(event: React.DragEvent, payload: PaletteDragPayload) {
  event.dataTransfer.setData(PALETTE_DATA_FORMAT, JSON.stringify(payload));
  event.dataTransfer.effectAllowed = "move";
}

interface SidebarProps {
  className?: string;
  /** Called after a tap adds something, so a drawer can get out of the way. */
  onAdded?: () => void;
  /** Collapses the panel on wide screens. */
  onCollapse?: () => void;
}

export default function Sidebar({ className = "", onAdded, onCollapse }: SidebarProps) {
  const legend = useDiagramStore((state) => state.diagram.legend);
  const addContainer = useDiagramStore((state) => state.addContainer);
  const addBlock = useDiagramStore((state) => state.addBlock);
  const addText = useDiagramStore((state) => state.addText);
  const { screenToFlowPosition } = useReactFlow();

  /** Touch screens can't drag from here, so tapping adds at the middle of what's on screen. */
  function canvasCenter() {
    const pane = document.querySelector(".react-flow")?.getBoundingClientRect();
    return screenToFlowPosition({
      x: pane ? pane.left + pane.width / 2 : window.innerWidth / 2,
      y: pane ? pane.top + pane.height / 2 : window.innerHeight / 2,
    });
  }

  /**
   * Where a tapped item goes: centred on the screen, or the nearest spot close by that's clear of what's already
   * there (so several taps don't pile items on top of each other), on the grid when snapping to it is on.
   */
  function spotFor(size: { width: number; height: number }) {
    const center = canvasCenter();
    const { diagram } = useDiagramStore.getState();
    const nodes = getActiveSection(diagram).nodes;
    const hidden = hiddenIds(nodes, diagram.layers);
    // Only what's on the canvas itself: a new box isn't put in a container, so it may go over one's empty space.
    const boxes = nodes
      .filter((node) => !hidden.has(node.id) && node.type !== "container")
      .map((node) => boxOf(absolutePosition(node, nodes), node.size));
    const prefs = useCanvasPrefs.getState();
    let preferred = { x: Math.round(center.x - size.width / 2), y: Math.round(center.y - size.height / 2) };
    if (prefs.snapToGrid) {
      const grid = snapToGrid(preferred, prefs.gridSize);
      preferred = { x: preferred.x + grid.dx, y: preferred.y + grid.dy };
    }
    return freeSpot(preferred, size, boxes);
  }

  function tapAddContainer() {
    addContainer(spotFor({ width: 320, height: 64 }));
    onAdded?.();
  }

  /** Into the selected container (below what's in it), like a component; otherwise in the middle of the screen. */
  function tapAddText() {
    const { diagram, selectedNodeIds } = useDiagramStore.getState();
    const nodes = getActiveSection(diagram).nodes;
    const selected = selectedNodeIds.length === 1 ? nodes.find((node) => node.id === selectedNodeIds[0]) : undefined;
    const containerId = selected?.type === "container" ? selected.id : selected?.parentId;
    if (containerId) {
      addText(nextSlotInContainer(nodes, containerId), undefined, containerId);
    } else {
      addText(spotFor({ width: 160, height: 32 }));
    }
    onAdded?.();
  }

  /** A legend box, at the middle of the screen (it describes the canvas, so it isn't put in a container). */
  function tapAddLegend() {
    useDiagramStore.getState().addLegendBox(spotFor({ width: 200, height: 60 }));
    onAdded?.();
  }

  function tapAddLine() {
    useDiagramStore.getState().addFreeLine(spotFor(NEW_LINE_SIZE));
    onAdded?.();
  }

  function tapAddBlock(colorKey: BlockColorKey) {
    const { diagram, selectedNodeIds } = useDiagramStore.getState();
    const nodes = getActiveSection(diagram).nodes;
    const selected = selectedNodeIds.length === 1 ? nodes.find((node) => node.id === selectedNodeIds[0]) : undefined;
    const containerId = selected?.type === "container" ? selected.id : selected?.parentId;
    if (containerId) {
      addBlock(nextSlotInContainer(nodes, containerId), containerId, colorKey);
    } else {
      addBlock(spotFor({ width: 140, height: 56 }), null, colorKey);
    }
    onAdded?.();
  }

  function tapAddShape(info: ShapeInfo) {
    addBlock(spotFor(info.size), null, undefined, info.shape);
    onAdded?.();
  }

  useRegisterCommands("palette", [
    { id: "add-container", label: "Add a container", group: "Insert", words: "group box", edits: true, run: tapAddContainer },
    { id: "add-component", label: "Add a component", group: "Insert", words: "block box", edits: true, run: () => tapAddBlock(legend[0]?.key ?? "") },
    { id: "add-text", label: "Add a text box", group: "Insert", words: "label note", edits: true, run: tapAddText },
    { id: "add-legend", label: "Add a legend box", group: "Insert", words: "key", edits: true, run: tapAddLegend },
    { id: "add-line", label: "Add a line", group: "Insert", words: "free line arrow", edits: true, run: tapAddLine },
    ...ALL_SHAPES.map((info) => ({
      id: `add-shape-${info.shape}`,
      label: `Add a ${info.label.toLowerCase()} shape`,
      group: "Insert" as const,
      words: "flowchart shape",
      edits: true,
      run: () => tapAddShape(info),
    })),
  ]);

  function itemProps(add: () => void, payload: PaletteDragPayload) {
    return {
      role: "button",
      tabIndex: 0,
      draggable: true,
      onDragStart: (event: React.DragEvent) => startDrag(event, payload),
      onClick: add,
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          add();
        }
      },
    } as const;
  }

  return (
    <aside className={`flex flex-col gap-5 overflow-y-auto border-r border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950 ${className}`}>
      <section>
        {/* The collapse button shares the panel's first line. */}
        <div className="mb-2 flex items-center gap-2">
          <h2 className={`${HEADING_TEXT} flex-1`}>
            Containers
            <kbd className={KBD} title="Keyboard shortcut">C</kbd>
          </h2>
          {onCollapse && <PanelToggle side="left" expanded label="the components panel" onClick={onCollapse} />}
        </div>
        <div {...itemProps(tapAddContainer, { kind: "container" })} className={ITEM}>
          <span aria-hidden className="h-5 w-7 shrink-0 rounded border-2 border-dashed border-zinc-400 dark:border-zinc-500" />
          <span className="flex-1 truncate">Container</span>
          <Icon name="grip" className={GRIP} />
        </div>
      </section>

      <section>
        <h2 className={HEADING}>
          Text
          <kbd className={KBD} title="Keyboard shortcut">T</kbd>
        </h2>
        <div {...itemProps(tapAddText, { kind: "text" })} className={ITEM}>
          <span aria-hidden className="flex h-5 w-7 shrink-0 items-center justify-center rounded border border-dashed border-zinc-300 font-serif text-sm font-semibold text-zinc-600 dark:border-zinc-600 dark:text-zinc-300">
            T
          </span>
          <span className="flex-1 truncate">Text box</span>
          <Icon name="grip" className={GRIP} />
        </div>
        <div {...itemProps(tapAddLegend, { kind: "legend" })} className={ITEM} title="A box listing the categories used on this canvas, with their colours">
          <span aria-hidden className="flex h-5 w-7 shrink-0 flex-col justify-center gap-0.5 rounded border border-dashed border-zinc-300 px-1 dark:border-zinc-600">
            <span className="h-1 w-full rounded-sm bg-emerald-400" />
            <span className="h-1 w-full rounded-sm bg-amber-400" />
          </span>
          <span className="flex-1 truncate">Legend box</span>
          <Icon name="grip" className={GRIP} />
        </div>
        <div {...itemProps(tapAddLine, { kind: "line" })} className={ITEM} title="A line joined to nothing (Visio's Line tool): drag its ends anywhere; Shift keeps it level, upright or at 45°">
          <svg aria-hidden viewBox="0 0 28 20" className="h-5 w-7 shrink-0 text-zinc-500">
            <path d="M3 16L23 4" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" />
            <path d="M18 3.5L24.5 3L22 9" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="flex-1 truncate">Line</span>
          <Icon name="grip" className={GRIP} />
        </div>
      </section>

      <section>
        <h2 className={HEADING}>
          Components
          <kbd className={KBD} title="Keyboard shortcut">B</kbd>
        </h2>
        <div className="flex flex-col gap-1">
          {legend.length === 0 && (
            <p className="rounded-lg border border-dashed border-zinc-300 p-3 text-xs leading-snug text-zinc-500 dark:border-zinc-700">
              Add a legend entry to get a component for it.
            </p>
          )}
          {legend.map((entry) => (
            <div key={entry.key} {...itemProps(() => tapAddBlock(entry.key), { kind: "block", colorKey: entry.key })} className={ITEM}>
              <span
                aria-hidden
                className="h-5 w-7 shrink-0 rounded border border-black/15 dark:border-white/15"
                style={{ backgroundColor: entry.color }}
              />
              <span className="flex-1 truncate" title={entry.label}>{entry.label}</span>
              <Icon name="grip" className={GRIP} />
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className={HEADING}>Flowchart</h2>
        <div className="grid grid-cols-4 gap-1">
          {SHAPES.map((info) => (
            <div
              key={info.shape}
              {...itemProps(() => tapAddShape(info), { kind: "shape", shape: info.shape })}
              title={`${info.label}: ${info.hint}`}
              aria-label={`${info.label} shape`}
              className="flex cursor-grab flex-col items-center gap-1 rounded-lg border border-transparent p-1.5 text-[10px] text-zinc-600 transition-colors hover:border-zinc-200 hover:bg-zinc-50 active:cursor-grabbing dark:text-zinc-300 dark:hover:border-zinc-800 dark:hover:bg-zinc-900"
            >
              <ShapeIcon info={info} />
              <span className="w-full truncate text-center">{info.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className={HEADING}>Basic shapes</h2>
        <div className="grid grid-cols-4 gap-1">
          {BASIC_SHAPES.map((info) => (
            <div
              key={info.shape}
              {...itemProps(() => tapAddShape(info), { kind: "shape", shape: info.shape })}
              title={`${info.label}: ${info.hint}`}
              aria-label={`${info.label} shape`}
              className="flex cursor-grab flex-col items-center gap-1 rounded-lg border border-transparent p-1.5 text-[10px] text-zinc-600 transition-colors hover:border-zinc-200 hover:bg-zinc-50 active:cursor-grabbing dark:text-zinc-300 dark:hover:border-zinc-800 dark:hover:bg-zinc-900"
            >
              <ShapeIcon info={info} />
              <span className="w-full truncate text-center">{info.label}</span>
            </div>
          ))}
        </div>
      </section>

      <p className="mt-auto rounded-lg bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
        Drag onto the canvas or click to add. Drop a component on a container, or select the container first, to put it inside. Double-click a text box to write in it.
      </p>
    </aside>
  );
}

/** A flowchart shape in miniature, outlined as draw.io's palette shows it. */
export function ShapeIcon({ info, className = "h-6 w-9" }: { info: ShapeInfo; className?: string }) {
  const stroke = "currentColor";
  return (
    <svg viewBox="-4 -4 108 108" preserveAspectRatio="none" className={className} aria-hidden>
      {info.path ? (
        <>
          <path d={info.path} fill="none" stroke={stroke} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          {info.detail && <path d={info.detail} fill="none" stroke={stroke} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
        </>
      ) : (
        <rect x={0} y={10} width={100} height={80} rx={info.shape === "terminal" ? 40 : 0} fill="none" stroke={stroke} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  );
}
