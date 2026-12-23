"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ConnectionMode,
  ReactFlow,
  SelectionMode,
  applyNodeChanges,
  getNodesBounds,
  getViewportForBounds,
  useNodesInitialized,
  useReactFlow,
  useStore,
  useStoreApi,
  type Connection,
  type EdgeChange,
  type OnBeforeDelete,
  type OnConnectEnd,
  type NodeChange,
  type NodeDimensionChange,
  type NodePositionChange,
  type OnNodeDrag,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useTheme } from "next-themes";
import { useMounted } from "@/components/app/theme-toggle";
import { getActiveSection, selectedEdgeIdsOf, useDiagramStore, type NodesChangeOptions } from "@/lib/diagram/store";
import { fromFlowNodes, historyKey, toFlowEdges, toFlowNodes, type FlowNode } from "@/lib/diagram/layout/flowAdapter";
import {
  MIN_NODE_SIZE,
  absolutePosition,
  containerAt,
  containerInsets,
  dropIntoContainers,
  growContainerToFit,
  hasAncestorIn,
  nudgeNodes,
} from "@/lib/diagram/layout/layout";
import { alignmentLines, boxOf, nearestGaps, snapResize, snapToBoxes, snapToGrid, snapToGuides, unionBox, type Box } from "@/lib/diagram/layout/guides";
import { hiddenIds, lockedIds } from "@/lib/diagram/features/layers";
import { loadCanvasPrefs, useCanvasPrefs } from "../shared/canvasPrefs";
import Rulers from "./Rulers";
import { changeMarksForView } from "@/lib/diagram/features/compare";
import ContainerNode from "./nodes/ContainerNode";
import BlockNode from "./nodes/BlockNode";
import TextNode from "./nodes/TextNode";
import { shapeInfo } from "@/lib/diagram/shapes";
import PixelGuides, { useGuides } from "./PixelGuides";
import ConnectionEdge from "./edges/ConnectionEdge";
import ConnectionPreview from "./edges/ConnectionPreview";
import { glueBoxes } from "./edges/glueTargets";
import { findGlue, POINT_REACH } from "@/lib/diagram/layout/glue";
import { connectionThrough, setSpliceDrag, useSplice } from "./edges/splice";
import { addL1ContextAndShow, useCanvasFocus } from "./canvasFocus";
import { startEditingEdge } from "./edges/edgeEditing";
import EdgeMenu, { closeEdgeMenu, openEdgeMenu } from "./edges/EdgeMenu";
import CanvasMenu, { closeCanvasMenu, openCanvasMenu } from "./CanvasMenu";
import { MAX_ZOOM, MIN_ZOOM, ZoomBar, ZoomKeys } from "./ZoomControls";

const MULTI_SELECT_KEYS = ["Shift", "Meta", "Control"];
import GrabHoles from "./edges/GrabHoles";
import { l1Neighbours } from "@/lib/diagram/features/levelTools";
import { requestDelete } from "../shared/deletePrompt";
import { useCompareView } from "../shared/compareView";
import { useRenderEverything } from "../shared/exportRendering";
import { Icon } from "../shared/Icon";
import { PALETTE_DATA_FORMAT, type PaletteDragPayload } from "../Sidebar";
import { useReadOnly } from "../shared/viewMode";
import { flowSteps, usePresentation } from "../shared/presentation";
import { useShiftHeld, useTrackShift } from "../shared/shiftKey";
import { NEW_LINE_SIZE } from "@/lib/diagram/freeLine";
import type { BlockColorKey, CanvasGuides, ConnectionSide, ContainerNodeData, DiagramNode, Position } from "@/lib/diagram/types";

function subscribeWide(callback: () => void) {
  const query = window.matchMedia("(min-width: 768px)");
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

/** The minimap covers too much of a phone-sized canvas. */
function useIsWide() {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia("(min-width: 768px)").matches, () => true);
}

const nodeTypes = { container: ContainerNode, block: BlockNode, text: TextNode };

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** How close (in screen pixels) a dragged box's edge or middle must come to another's to snap to it. */
const SNAP_DISTANCE = 6;

/**
 * Lines up a drag with the other boxes, to the pixel: rounds the moved positions to whole pixels, snaps the
 * moved boxes (together) to the nearest edge or middle of another box unless Alt is held, and reports the
 * guides, gaps and position to show. Changes positions in place; children of a moved container are left alone.
 */
interface DragSnapping {
  /** The view's ruler guides. */
  guides?: CanvasGuides;
  /** Grid spacing to snap to, when snapping to the grid is on. */
  grid?: number;
  /** Shapes not shown, which nothing snaps to. */
  hidden?: ReadonlySet<string>;
}

export function snapDrag(changes: NodePositionChange[], nodes: DiagramNode[], zoom: number, free: boolean, snapping: DragSnapping = {}) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const moving = new Set(changes.map((change) => change.id));
  const parentOffset = (node: DiagramNode) => {
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    return parent ? absolutePosition(parent, nodes) : { x: 0, y: 0 };
  };
  const leading = changes.filter((change) => {
    const node = byId.get(change.id);
    return node && !hasAncestorIn(node, nodes, moving);
  });
  for (const change of leading) {
    change.position = { x: Math.round(change.position!.x), y: Math.round(change.position!.y) };
  }
  const boxes = leading.map((change) => {
    const node = byId.get(change.id)!;
    const offset = parentOffset(node);
    return boxOf({ x: change.position!.x + offset.x, y: change.position!.y + offset.y }, node.size);
  });
  const moved = unionBox(boxes);
  if (!moved) return null;
  const others = nodes
    .filter((node) => !moving.has(node.id) && !hasAncestorIn(node, nodes, moving) && !snapping.hidden?.has(node.id))
    .map((node) => boxOf(absolutePosition(node, nodes), node.size));
  const snap = free ? { dx: 0, dy: 0, lines: alignmentLines(moved, others) } : snapToBoxes(moved, others, SNAP_DISTANCE / zoom);
  let dx = Math.round(snap.dx);
  let dy = Math.round(snap.dy);
  if (!free) {
    // A ruler guide that's nearer wins over another box (as in Visio, guides are what you put there to line up to);
    // where neither is close, the grid (when on) takes the top-left corner.
    const guide = snapToGuides(moved, snapping.guides ?? {}, SNAP_DISTANCE / zoom);
    if (guide.dx !== null && (!dx || Math.abs(guide.dx) < Math.abs(dx))) dx = Math.round(guide.dx);
    if (guide.dy !== null && (!dy || Math.abs(guide.dy) < Math.abs(dy))) dy = Math.round(guide.dy);
    if (snapping.grid) {
      const grid = snapToGrid(moved, snapping.grid);
      if (!dx && guide.dx === null) dx = Math.round(grid.dx);
      if (!dy && guide.dy === null) dy = Math.round(grid.dy);
    }
  }
  if (dx || dy) {
    for (const change of leading) change.position = { x: change.position!.x + dx, y: change.position!.y + dy };
  }
  const box = { ...moved, x: moved.x + dx, y: moved.y + dy };
  return {
    lines: dx === Math.round(snap.dx) && dy === Math.round(snap.dy) ? snap.lines : alignmentLines(box, others),
    gaps: nearestGaps(box, others),
    readout: { box, text: `x ${box.x} · y ${box.y}` },
  };
}

interface ResizeStart {
  id: string;
  position: { x: number; y: number };
  size: { width: number; height: number };
}

/** The ids of a node, the containers it's in and everything inside it: a resize doesn't snap to those. */
function relatives(node: DiagramNode, nodes: DiagramNode[]): Set<string> {
  const ids = new Set<string>([node.id]);
  for (const parent of containersOf(node, nodes)) ids.add(parent);
  for (const candidate of nodes) if (containersOf(candidate, nodes).includes(node.id)) ids.add(candidate.id);
  return ids;
}

/** The containers a node is in, innermost first. */
function containersOf(node: DiagramNode, nodes: DiagramNode[]): string[] {
  const found: string[] = [];
  for (let parent = node.parentId; parent && !found.includes(parent); parent = nodes.find((candidate) => candidate.id === parent)?.parentId) {
    found.push(parent);
  }
  return found;
}

/**
 * Lines up a resize with the other boxes, as `snapDrag` does for moves: the edges the handle moves snap to other
 * boxes' edges and middles, or to the same width or height as another box (unless Alt is held). Changes the
 * resize's size and position in place (and a container's children, so they stay put), and reports the guides,
 * size markers, gaps and W × H to show.
 */
function snapResizeChanges(
  changes: NodeChange[],
  resize: NodeDimensionChange & { dimensions: { width: number; height: number } },
  node: DiagramNode,
  start: ResizeStart,
  nodes: DiagramNode[],
  zoom: number,
  free: boolean,
) {
  const parent = node.parentId ? nodes.find((candidate) => candidate.id === node.parentId) : undefined;
  const offset = parent ? absolutePosition(parent, nodes) : { x: 0, y: 0 };
  const moved = changes.find((change): change is NodePositionChange => change.type === "position" && change.id === node.id && !!change.position);
  const position = moved?.position ?? node.position;
  const { width, height } = resize.dimensions;
  const edges = {
    left: position.x !== start.position.x,
    right: position.x === start.position.x && width !== start.size.width,
    top: position.y !== start.position.y,
    bottom: position.y === start.position.y && height !== start.size.height,
  };
  const raw: Box = { x: position.x + offset.x, y: position.y + offset.y, width, height };
  const skip = relatives(node, nodes);
  const others = nodes.filter((other) => !skip.has(other.id)).map((other) => boxOf(absolutePosition(other, nodes), other.size));
  const snap = snapResize(raw, edges, others, free ? 0 : SNAP_DISTANCE / zoom, MIN_NODE_SIZE[node.type]);

  // A container can't be snapped smaller than what's inside it: keep the unsnapped size on that axis instead.
  // Snapping to a middle can land on half a pixel.
  let box = { x: Math.round(snap.box.x), y: Math.round(snap.box.y), width: Math.round(snap.box.width), height: Math.round(snap.box.height) };
  let kept = true;
  if (node.type === "container") {
    const insets = containerInsets(node.data as ContainerNodeData);
    const content = unionBox(nodes.filter((child) => child.parentId === node.id).map((child) => boxOf(absolutePosition(child, nodes), child.size)));
    if (content) {
      if (box.x > content.x - insets.left || box.x + box.width < content.x + content.width + insets.right) {
        box = { ...box, x: raw.x, width: raw.width };
        kept = false;
      }
      if (box.y > content.y - insets.top || box.y + box.height < content.y + content.height + insets.bottom) {
        box = { ...box, y: raw.y, height: raw.height };
        kept = false;
      }
    }
  }

  resize.dimensions = { width: box.width, height: box.height };
  const dx = box.x - raw.x;
  const dy = box.y - raw.y;
  if (moved && (dx || dy)) {
    moved.position = { x: box.x - offset.x, y: box.y - offset.y };
    // React Flow moves a container's children back by the unsnapped change; the snap moved the edge a bit further.
    for (const change of changes) {
      if (change.type !== "position" || !change.position) continue;
      if (nodes.find((candidate) => candidate.id === change.id)?.parentId !== node.id) continue;
      change.position = { x: change.position.x - dx, y: change.position.y - dy };
    }
  }
  return {
    lines: kept ? snap.lines : [],
    gaps: [...(kept ? snap.sizes : []), ...nearestGaps(box, others)],
    readout: { box, text: `${box.width} × ${box.height}` },
  };
}

const edgeTypes = { connection: ConnectionEdge };

/**
 * Decides how a batch of React Flow changes is recorded in undo history.
 * Returns null when the batch is only selection or size measurement — not an edit.
 */
/** The axis a Shift-drag keeps to: the one it has moved further along, measured on the first dragged box. */
function straightAxis(dragged: NodePositionChange[], start: Map<string, Position>): "x" | "y" | null {
  const first = dragged.find((change) => start.has(change.id));
  if (!first?.position) return null;
  const from = start.get(first.id)!;
  return Math.abs(first.position.x - from.x) >= Math.abs(first.position.y - from.y) ? "x" : "y";
}

/** Holds every dragged box to where it started across `axis`'s other direction. */
function lockAxis(dragged: NodePositionChange[], start: Map<string, Position>, axis: "x" | "y") {
  const other = axis === "x" ? "y" : "x";
  for (const change of dragged) {
    const from = start.get(change.id);
    if (from && change.position) change.position = { ...change.position, [other]: from[other] };
  }
}

function historyOptionsFor(changes: NodeChange[]): NodesChangeOptions | null {
  const resized = changes.filter((change) => change.type === "dimensions" && change.resizing !== undefined);
  if (resized.length) {
    return { coalesceKey: historyKey("resize", resized.map((change) => ("id" in change ? change.id : ""))) };
  }
  const moved = changes.filter((change) => change.type === "position");
  if (moved.length) {
    return { coalesceKey: historyKey("move", moved.map((change) => ("id" in change ? change.id : ""))) };
  }
  if (changes.some((change) => change.type === "remove" || change.type === "add" || change.type === "replace")) {
    return {};
  }
  return null;
}

/** Below this zoom the text on a box is too small to read, so a big diagram opens at this zoom instead of fitting. */
const READABLE_ZOOM = 0.5;

/**
 * Sets the view when a tab opens: the whole diagram if it is readable that way, otherwise at a readable zoom
 * starting at the top left (where a flow begins), with the minimap and the scroll to reach the rest. The canvas
 * is keyed by tab, so this runs once for each.
 */
function InitialView() {
  const initialized = useNodesInitialized();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const { getNodes, setViewport } = useReactFlow();
  const presenting = usePresentation((state) => state.presenting);
  const done = useRef(false);
  useEffect(() => {
    if (!initialized || !width || !height) return;
    // Presenting, the whole tab is always shown, and again whenever the screen changes size (going full screen).
    if (done.current && !presenting) return;
    const nodes = getNodes();
    if (!nodes.length) return;
    done.current = true;
    const bounds = getNodesBounds(nodes);
    const fit = getViewportForBounds(bounds, width, height, 0.2, presenting ? 2 : 1.25, presenting ? 0.06 : 0.1);
    if (fit.zoom >= READABLE_ZOOM || presenting) {
      void setViewport(fit);
      return;
    }
    const margin = 40;
    void setViewport({ x: margin - bounds.x * READABLE_ZOOM, y: margin - bounds.y * READABLE_ZOOM, zoom: READABLE_ZOOM });
  }, [initialized, width, height, getNodes, setViewport, presenting]);
  return null;
}

export default function Canvas() {
  useTrackShift();
  useEffect(loadCanvasPrefs, []);
  const grid = useCanvasPrefs((state) => state.grid);
  const gridSize = useCanvasPrefs((state) => state.gridSize);
  const shiftDown = useShiftHeld((state) => state.held);
  const diagram = useDiagramStore((state) => state.diagram);
  const presenting = usePresentation((state) => state.presenting);
  const selectedNodeIds = useDiagramStore((state) => state.selectedNodeIds);
  const setActiveSectionNodes = useDiagramStore((state) => state.setActiveSectionNodes);
  const openDetail = useDiagramStore((state) => state.openDetail);
  const setSelection = useDiagramStore((state) => state.setSelection);
  // Every selected connection, as a string so the list only changes when the selection does.
  const selectedEdgeKey = useDiagramStore((state) => selectedEdgeIdsOf(state).join(" "));
  const toggleSelectedEdge = useDiagramStore((state) => state.toggleSelectedEdge);
  const setSelectedEdge = useDiagramStore((state) => state.setSelectedEdge);
  const addConnection = useDiagramStore((state) => state.addConnection);
  const addConnectedBlock = useDiagramStore((state) => state.addConnectedBlock);
  const spliceConnection = useDiagramStore((state) => state.spliceConnection);
  const deleteConnections = useDiagramStore((state) => state.deleteConnections);
  const addContainer = useDiagramStore((state) => state.addContainer);
  const addBlock = useDiagramStore((state) => state.addBlock);
  const addText = useDiagramStore((state) => state.addText);
  const { screenToFlowPosition, fitView, getNode, getInternalNode, getZoom } = useReactFlow();
  const showGuides = useGuides((state) => state.show);
  const clearGuides = useGuides((state) => state.clear);
  const hoverNode = useGuides((state) => state.hover);
  const setResizing = useGuides((state) => state.setResizing);
  const resizingBox = useGuides((state) => state.resizing);
  // Where the box being resized started, to tell which edges the handle moves.
  const resizeStart = useRef<ResizeStart | null>(null);
  // Alt while dragging moves freely, without snapping to other boxes.
  const altHeld = useRef(false);
  const shiftHeld = useRef(false);
  useEffect(() => {
    const update = (event: KeyboardEvent | PointerEvent) => {
      altHeld.current = event.altKey;
      shiftHeld.current = event.shiftKey;
    };
    window.addEventListener("keydown", update);
    window.addEventListener("keyup", update);
    window.addEventListener("pointermove", update);
    return () => {
      window.removeEventListener("keydown", update);
      window.removeEventListener("keyup", update);
      window.removeEventListener("pointermove", update);
    };
  }, []);
  useEffect(() => clearGuides, [clearGuides]);
  const focus = useCanvasFocus((state) => state.target);
  const comparePair = useCompareView((state) => state.pair);
  const renderEverything = useRenderEverything((state) => state.on);
  const { resolvedTheme } = useTheme();
  const mounted = useMounted();
  const wide = useIsWide();
  const readOnly = useReadOnly();
  const colorMode = mounted && resolvedTheme === "dark" ? "dark" : "light";

  const section = getActiveSection(diagram);
  // An empty internal design can start from what its component talks to at L1.
  const neighbourCount =
    section.parent && !section.nodes.length ? l1Neighbours(section.parent.section, section.parent.component, []).length : 0;

  // Going into an internal design zooms in, coming back out zooms out, so the change of level reads as one; other
  // changes of view (another tab) just swap. Worked out while rendering, from the view shown before.
  const level = section.parent ? 2 : 1;
  const [shown, setShown] = useState<{ id: string; level: number; transition?: string }>({ id: section.id, level });
  if (shown.id !== section.id) {
    setShown({
      id: section.id,
      level,
      transition: level > shown.level ? "bb-view-in" : level < shown.level ? "bb-view-out" : undefined,
    });
  }

  /** The middle of what's on screen, in diagram coordinates. */
  function paneCenter() {
    const pane = document.querySelector(".react-flow")?.getBoundingClientRect();
    return screenToFlowPosition({
      x: pane ? pane.left + pane.width / 2 : window.innerWidth / 2,
      y: pane ? pane.top + pane.height / 2 : window.innerHeight / 2,
    });
  }

  // While two tabs are compared on the canvas, what changed is outlined in its change's colour.
  const marks = useMemo(() => changeMarksForView(diagram, comparePair, section), [diagram, comparePair, section]);

  const layers = diagram.layers;
  const hidden = useMemo(() => hiddenIds(section.nodes, layers), [section.nodes, layers]);
  const flowNodes = useMemo(
    () => toFlowNodes(section.nodes, new Set(selectedNodeIds), marks, layers),
    [section.nodes, selectedNodeIds, marks, layers],
  );

  const plainEdges = useMemo(
    () =>
      toFlowEdges(
        section.edges ?? [],
        new Set(selectedEdgeKey ? selectedEdgeKey.split(" ") : []),
        colorMode === "dark",
        marks,
        diagram.numberConnections === true,
        new Map(section.nodes.map((node) => [node.id, node.data.label])),
        hidden,
      ),
    [section.edges, section.nodes, selectedEdgeKey, colorMode, marks, diagram.numberConnections, hidden],
  );

  // Presenting flow by flow: the connection on show stands out with its two ends, the ones still to come fade, and
  // so do components the flow hasn't reached yet.
  const flowStep = usePresentation((state) => (state.presenting && state.flow ? state.step : 0));
  const steps = useMemo(() => (flowStep ? flowSteps(diagram) : []), [flowStep, diagram]);
  const flowEdges = useMemo(() => {
    if (!flowStep || !steps.length) return plainEdges;
    const at = new Map(steps.map((edge, index) => [edge.id, index + 1]));
    return plainEdges.map((edge) => {
      const index = at.get(edge.id) ?? Infinity;
      if (index < flowStep) return edge;
      const now = index === flowStep;
      return {
        ...edge,
        className: now ? "bb-flow-now" : "bb-flow-later",
        data: { ...edge.data!, flow: now ? ("now" as const) : ("later" as const) },
        ...(now ? { style: { ...edge.style, stroke: "#2563eb", strokeWidth: Math.max(3, Number(edge.style?.strokeWidth ?? 0) + 1.5) } } : {}),
      };
    });
  }, [plainEdges, steps, flowStep]);
  const shownNodes = useMemo(() => {
    if (!flowStep || !steps.length) return flowNodes;
    const current = steps[flowStep - 1];
    const reached = new Set(steps.slice(0, flowStep).flatMap((edge) => [edge.source, edge.target]));
    return flowNodes.map((node) => {
      if (node.type === "container") return node;
      const flow = current && (node.id === current.source || node.id === current.target) ? "bb-flow-now" : reached.has(node.id) ? "" : "bb-flow-later";
      return flow ? { ...node, className: [node.className, flow].filter(Boolean).join(" ") } : node;
    });
  }, [flowNodes, steps, flowStep]);

  // Zoom to something found by search or picked in Compare. Going to another view remounts the canvas, so
  // this waits until those nodes are measured, and a frame more for the canvas's own fit-to-everything.
  useEffect(() => {
    if (!focus) return;
    const edge = focus.kind === "edge" ? section.edges?.find((candidate) => candidate.id === focus.id) : undefined;
    const ids = focus.kind === "nodes" ? focus.ids : edge ? [edge.source, edge.target] : [focus.id];
    if (!ids.every((id) => section.nodes.some((node) => node.id === id))) return;
    let cancelled = false;
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    void (async () => {
      for (let attempt = 0; attempt < 40 && !cancelled; attempt++) {
        await frame();
        if (ids.every((id) => getNode(id)?.measured?.width)) break;
      }
      await frame();
      if (cancelled) return;
      useCanvasFocus.getState().clear();
      // Several boxes need less room around them than one does, or they end up tiny.
      void fitView({ nodes: ids.map((id) => ({ id })), padding: ids.length > 2 ? 0.25 : 0.6, maxZoom: 1.25, duration: 300 });
    })();
    return () => {
      cancelled = true;
    };
  }, [focus, section, fitView, getNode]);

  const handleConnect = useCallback(
    (connection: Connection) => {
      addConnection({
        source: connection.source,
        target: connection.target,
        sourceSide: (connection.sourceHandle as ConnectionSide | null) ?? undefined,
        targetSide: (connection.targetHandle as ConnectionSide | null) ?? undefined,
      });
    },
    [addConnection],
  );

  // Let go away from any dot, as with the quick-add arrows: over a component, it connects to it (on the sides that
  // face each other); over a container or empty canvas, a new connected component is put there.
  const flowStore = useStoreApi();
  const handleConnectEnd: OnConnectEnd = useCallback(
    (event, state) => {
      if (state.isValid || state.toHandle || !state.fromNode || !state.fromHandle?.id) return;
      const point = "changedTouches" in event ? event.changedTouches[0] : event;
      if (!point) return;
      const source = state.fromNode.id;
      // Visio's glue: on a box's edge, the line joins that point of it; anywhere on a component, the facing sides.
      const dropped = screenToFlowPosition({ x: point.clientX, y: point.clientY });
      const glue = findGlue(dropped, glueBoxes(flowStore.getState().nodeLookup, [source]), flowStore.getState().transform[2]);
      if (glue?.side && getNode(source)?.type !== "text") {
        addConnection({ source, target: glue.nodeId, sourceSide: state.fromHandle.id as ConnectionSide, targetSide: glue.side, ...(glue.along !== undefined ? { targetAt: glue.along } : {}) });
        return;
      }
      const under = document.elementsFromPoint(point.clientX, point.clientY);
      const targetId = under
        .map((element) => element.closest<HTMLElement>(".react-flow__node"))
        .find((element) => element && element.dataset.id !== source)?.dataset.id;
      const target = targetId ? getNode(targetId) : undefined;
      if (target?.type === "text" || getNode(source)?.type === "text") return;
      if (target?.type === "block") {
        addConnection({ source, target: target.id });
        return;
      }
      if (target || under.some((element) => element.closest(".react-flow__pane"))) {
        addConnectedBlock(source, state.fromHandle.id as ConnectionSide, undefined, screenToFlowPosition({ x: point.clientX, y: point.clientY }));
      }
    },
    [addConnection, addConnectedBlock, getNode, screenToFlowPosition, flowStore],
  );

  // The click that ends a resize isn't a click on the box: with Shift held (keeping its proportions) React Flow would
  // read it as Shift-click and take the box out of the selection.
  useEffect(() => {
    const swallow = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest?.(".react-flow__resize-control")) event.stopPropagation();
    };
    window.addEventListener("click", swallow, true);
    return () => window.removeEventListener("click", swallow, true);
  }, []);

  // Whether the click being handled was with Shift, Cmd or Ctrl: such a click adds a line to the selected ones, or
  // takes it out (`onEdgeClick`), rather than selecting just it. Noted before React Flow handles the click.
  const addingToSelection = useRef(false);
  useEffect(() => {
    const note = (event: MouseEvent) => {
      addingToSelection.current = event.shiftKey || event.metaKey || event.ctrlKey;
    };
    window.addEventListener("click", note, true);
    return () => window.removeEventListener("click", note, true);
  }, []);

  // Connections live in the store; React Flow reports clicks and the Delete key here.
  const handleEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      const removed = changes.flatMap((change) => (change.type === "remove" ? [change.id] : []));
      if (removed.length) deleteConnections(removed);
      if (addingToSelection.current) return;
      // A selection box also selects the lines between the boxes in it; picking one of those would clear the boxes.
      if (flowStore.getState().userSelectionRect) return;
      const picked = changes.find((change) => change.type === "select" && change.selected);
      if (picked && picked.type === "select") setSelectedEdge(picked.id);
    },
    [deleteConnections, setSelectedEdge, flowStore],
  );

  // Delete goes through the store, which prunes connections and records a single undo step. A container
  // holding components asks first whether to keep them (React Flow would delete them too).
  const handleBeforeDelete: OnBeforeDelete = useCallback(
    async ({ nodes, edges }) => {
      // React Flow adds a deleted container's children to the list; only delete those that were selected themselves.
      const listed = new Set(nodes.map((node) => node.id));
      const all = section.nodes;
      const ids = nodes
        .filter((node) => {
          const own = all.find((candidate) => candidate.id === node.id);
          return !own || !hasAncestorIn(own, all, listed) || selectedNodeIds.includes(node.id);
        })
        .map((node) => node.id);
      // Returning false cancels React Flow's own delete, edges included, so a selected connection is deleted here.
      // Only selected ones: the list also has the kept components' connections.
      const edgeIds = edges.filter((edge) => edge.selected).map((edge) => edge.id);
      requestDelete(ids, edgeIds);
      return false;
    },
    [selectedNodeIds, section.nodes],
  );

  const handlePaneClick = useCallback(() => {
    setSelection([]);
    setSelectedEdge(null);
  }, [setSelection, setSelectedEdge]);

  // Where the dragged boxes started (for Shift's straight moves), and the view before a Ctrl/⌘+drag that copies.
  const dragStart = useRef<Map<string, Position>>(new Map());
  // Where the last move of a drag put each box, after snapping (see `handleNodesChange`).
  const lastDragged = useRef<Map<string, Position>>(new Map());
  const copyDrag = useRef<DiagramNode[] | null>(null);

  const handleNodesChange = useCallback(
    (changes: NodeChange[]) => {
      // Selection lives in the store; React Flow reports clicks, shift-clicks and box selection here.
      const selectChanges = changes.filter((change) => change.type === "select");
      const removed = new Set(
        changes.flatMap((change) => (change.type === "remove" ? [change.id] : [])),
      );
      if (selectChanges.length || removed.size) {
        const next = new Set(selectedNodeIds);
        for (const change of selectChanges) {
          if (change.selected) next.add(change.id);
          else next.delete(change.id);
        }
        removed.forEach((id) => next.delete(id));
        setSelection([...next]);
      }

      // While dragging, positions go to whole pixels and line up with other boxes (Alt to move freely).
      const dragged = changes.filter(
        (change): change is NodePositionChange => change.type === "position" && !!change.dragging && !!change.position,
      );
      // Letting go, React Flow reports its own position for each dragged box, which leaves out the snapping and
      // Shift's straight line: each box stays where the last move put it instead.
      for (const change of changes) {
        if (change.type !== "position" || change.dragging || !change.position) continue;
        const last = lastDragged.current.get(change.id);
        if (last) change.position = last;
      }
      if (dragged.length) {
        // Shift keeps the move straight, across or up and down, whichever it has gone further (as in Visio).
        const lock = shiftHeld.current ? straightAxis(dragged, dragStart.current) : null;
        if (lock) lockAxis(dragged, dragStart.current, lock);
        const prefs = useCanvasPrefs.getState();
        const guides = snapDrag(dragged, section.nodes, getZoom(), altHeld.current, {
          guides: section.guides,
          grid: prefs.snapToGrid ? prefs.gridSize : undefined,
          hidden,
        });
        if (lock) lockAxis(dragged, dragStart.current, lock);
        if (guides) showGuides(guides);
        for (const change of dragged) lastDragged.current.set(change.id, change.position!);
      }
      // While resizing, sizes go to whole pixels, snap to other boxes (Alt to resize freely) and are measured.
      const resizing = changes.filter(
        (change): change is NodeDimensionChange & { dimensions: { width: number; height: number } } =>
          change.type === "dimensions" && !!change.resizing && !!change.dimensions,
      );
      for (const change of resizing) {
        change.dimensions = { width: Math.round(change.dimensions.width), height: Math.round(change.dimensions.height) };
      }
      for (const change of changes) {
        if (change.type === "position" && change.position && !change.dragging) {
          change.position = { x: Math.round(change.position.x), y: Math.round(change.position.y) };
        }
      }
      if (resizing.length === 1) {
        const node = section.nodes.find((candidate) => candidate.id === resizing[0].id);
        if (node) {
          if (resizeStart.current?.id !== node.id) resizeStart.current = { id: node.id, position: node.position, size: node.size };
          setResizing(true);
          // Shift keeps the proportions (the handles do that): snapping to other boxes would break them.
          const guides = snapResizeChanges(changes, resizing[0], node, resizeStart.current, section.nodes, getZoom(), altHeld.current || shiftHeld.current);
          showGuides(guides);
        }
      } else if (changes.some((change) => change.type === "dimensions" && change.resizing === false)) {
        resizeStart.current = null;
        clearGuides();
      }

      const options = historyOptionsFor(changes);
      if (!options) return;
      const updated = fromFlowNodes(applyNodeChanges(changes, flowNodes) as FlowNode[], section.nodes);
      // A component resized past its container's edge makes the container grow, as when dragging.
      const parents = new Set(
        changes.flatMap((change) =>
          change.type === "dimensions" ? (updated.find((node) => node.id === change.id)?.parentId ?? []) : [],
        ),
      );
      setActiveSectionNodes([...parents].reduce((nodes, id) => growContainerToFit(nodes, id), updated), options);
    },
    [flowNodes, section.nodes, section.guides, hidden, selectedNodeIds, setActiveSectionNodes, setSelection, getZoom, showGuides, clearGuides, setResizing],
  );

  // Dropping decides which container each dragged component is in: into one, out of one, or across.
  // A component on its own, with no connections yet, can be dropped on a line to go in the middle of it. Only
  // those: one already wired in is being rearranged, and splitting a line under it would surprise.
  const handleNodeDragStart: OnNodeDrag = useCallback(
    (event, node, dragged) => {
      dragStart.current = new Map(dragged.map((moved) => [moved.id, { ...moved.position }]));
      lastDragged.current = new Map();
      // Ctrl+drag (⌘ on a Mac) leaves a copy where it's dropped, as in Visio; the boxes as they were are kept.
      const copying = !readOnly && (event.ctrlKey || event.metaKey);
      copyDrag.current = copying ? section.nodes : null;
      document.body.classList.toggle("bb-drag-copy", copying);
      const free =
        !copying && dragged.length === 1 && node.type === "block" && !(section.edges ?? []).some((edge) => edge.source === node.id || edge.target === node.id);
      setSpliceDrag(free ? node.id : null);
    },
    [section.edges, section.nodes, readOnly],
  );

  const handleNodeDrag: OnNodeDrag = useCallback(
    (_event, node) => {
      if (useSplice.getState().dragging !== node.id) return;
      const internal = getInternalNode(node.id);
      if (!internal) return;
      const box = {
        ...internal.internals.positionAbsolute,
        width: internal.measured.width ?? node.width ?? 0,
        height: internal.measured.height ?? node.height ?? 0,
      };
      setSpliceDrag(node.id, connectionThrough(box, node.id, section.edges ?? []));
    },
    [getInternalNode, section.edges],
  );

  const handleNodeDragStop: OnNodeDrag = useCallback(
    (_event, node, dragged) => {
      clearGuides();
      const { dragging, edgeId } = useSplice.getState();
      setSpliceDrag(null);
      const before = copyDrag.current;
      const start = dragStart.current;
      copyDrag.current = null;
      dragStart.current = new Map();
      lastDragged.current = new Map();
      document.body.classList.remove("bb-drag-copy");
      const key = historyKey("move", dragged.map((moved) => moved.id));
      if (before) {
        const movedAtAll = dragged.some((moved) => {
          const from = start.get(moved.id);
          return !from || from.x !== Math.round(moved.position.x) || from.y !== Math.round(moved.position.y);
        });
        if (movedAtAll) useDiagramStore.getState().dragCopy(before, dragged.map((moved) => moved.id), { coalesceKey: key });
        return;
      }
      const current = fromFlowNodes(flowNodes, section.nodes);
      // Where the boxes are in the diagram, not React Flow's own drag positions: those leave out snapping and a
      // Shift-drag's straight line.
      const nodes = dropIntoContainers(
        current,
        dragged.map((node) => ({ id: node.id, position: current.find((placed) => placed.id === node.id)?.position ?? node.position })),
      );
      // Same key as the drag itself, so the move, the re-parent and the split undo together.
      if (!nodes.every((moved, index) => moved === current[index])) setActiveSectionNodes(nodes, { coalesceKey: key });
      if (dragging === node.id && edgeId) spliceConnection(edgeId, node.id, { coalesceKey: key });
    },
    [flowNodes, section.nodes, setActiveSectionNodes, clearGuides, spliceConnection],
  );

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const raw = event.dataTransfer.getData(PALETTE_DATA_FORMAT);
      if (!raw || readOnly) return;

      const payload = JSON.parse(raw) as PaletteDragPayload;
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });

      // Boxes dropped on a container go inside it; a container dropped on one is nested in it.
      const size =
        payload.kind === "container"
          ? { width: 320, height: 64 }
          : payload.kind === "shape"
            ? shapeInfo(payload.shape).size
            : payload.kind === "text"
              ? { width: 160, height: 32 }
              : payload.kind === "legend"
                ? { width: 200, height: 60 }
                : payload.kind === "line"
                  ? NEW_LINE_SIZE
                  : { width: 140, height: 56 };

      const target = containerAt(section.nodes, point);
      const insets = target ? containerInsets(target.node.data as ContainerNodeData) : null;
      const position =
        target && insets
          ? {
              x: Math.round(Math.max(insets.left, point.x - target.abs.x - size.width / 2)),
              y: Math.round(Math.max(insets.top, point.y - target.abs.y - size.height / 2)),
            }
          : { x: Math.round(point.x - size.width / 2), y: Math.round(point.y - size.height / 2) };
      // With snapping to the grid on, what's dropped lands on it too (Alt drops it where it is).
      const prefs = useCanvasPrefs.getState();
      if (prefs.snapToGrid && !event.altKey) {
        const grid = snapToGrid(position, prefs.gridSize);
        position.x = Math.round(position.x + grid.dx);
        position.y = Math.round(position.y + grid.dy);
      }

      if (payload.kind === "container") {
        addContainer(position, target?.node.id ?? null);
        return;
      }
      if (payload.kind === "legend") {
        useDiagramStore.getState().addLegendBox(position, target?.node.id ?? null);
        return;
      }
      if (payload.kind === "line") {
        useDiagramStore.getState().addFreeLine(position, target?.node.id ?? null);
        return;
      }
      if (payload.kind === "text") addText(position, undefined, target?.node.id ?? null);
      else if (payload.kind === "shape") addBlock(position, target?.node.id ?? null, undefined, payload.shape);
      else addBlock(position, target?.node.id ?? null, payload.colorKey as BlockColorKey);
      // Dropped on a line, the new component goes in the middle of it.
      if (payload.kind === "text") return;
      const added = useDiagramStore.getState().selectedNodeIds[0];
      const box = { x: point.x - size.width / 2, y: point.y - size.height / 2, ...size };
      const through = added ? connectionThrough(box, added, section.edges ?? []) : null;
      if (through) spliceConnection(through, added);
    },
    [addBlock, addContainer, addText, section.nodes, section.edges, readOnly, screenToFlowPosition, spliceConnection],
  );

  return (
    <ReactFlow
      key={section.id}
      className={[resizingBox ? "bb-resizing" : "", shown.id === section.id ? (shown.transition ?? "") : ""].join(" ").trim() || undefined}
      nodes={shownNodes}
      edges={flowEdges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      connectionMode={ConnectionMode.Loose}
      connectionLineComponent={ConnectionPreview}
      // A dot catches the line only close up, as in Visio; nearer a box than that, the line glues to the box's edge or
      // the box itself (`findGlue`, shown by ConnectionPreview and applied by handleConnectEnd), so it never leaps.
      connectionRadius={POINT_REACH}
      isValidConnection={(connection) =>
        connection.source !== connection.target &&
        getNode(connection.source)?.type !== "text" &&
        getNode(connection.target)?.type !== "text"
      }
      // A focused box would move 5 px per arrow press (React Flow's own keys); the editor's nudge (1 px, Shift: 10) runs instead.
      onKeyDownCapture={(event) => {
        // Ctrl/⌘+Enter on a focused box opens its internal design. Handled before React Flow, which reads Enter on a
        // box as "select it" and, with its multi-select key (⌘ on a Mac, Ctrl elsewhere) held, unselects it instead.
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
          const focused = (event.target as HTMLElement).closest?.<HTMLElement>(".react-flow__node");
          if (!focused) return;
          event.stopPropagation();
          event.preventDefault();
          const id = selectedNodeIds.length === 1 ? selectedNodeIds[0] : focused.dataset.id;
          if (id && !section.parent && section.nodes.some((candidate) => candidate.id === id && candidate.type === "block")) openDetail(id);
          return;
        }
        // React Flow quietly skips locked boxes on Delete; this deletes the rest and says why the locked ones stayed.
        if ((event.key === "Delete" || event.key === "Backspace") && !readOnly && !(event.target as HTMLElement).closest?.("input, textarea, [contenteditable]")) {
          const locked = lockedIds(section.nodes, layers);
          if (selectedNodeIds.some((id) => locked.has(id))) {
            event.stopPropagation();
            event.preventDefault();
            requestDelete(selectedNodeIds, selectedEdgeIdsOf(useDiagramStore.getState()));
            return;
          }
        }
        const direction = ARROWS[event.key];
        if (!direction || event.altKey || event.metaKey || event.ctrlKey) return;
        if (!(event.target as HTMLElement).closest?.(".react-flow__node")) return;
        // Stopping it here also keeps it from the editor's window shortcut, so the nudge is done here.
        event.stopPropagation();
        event.preventDefault();
        if (readOnly || !selectedNodeIds.length) return;
        const step = event.shiftKey ? 10 : 1;
        const locked = lockedIds(section.nodes, layers);
        const movable = selectedNodeIds.filter((id) => !locked.has(id));
        if (!movable.length) return;
        setActiveSectionNodes(nudgeNodes(section.nodes, movable, direction[0] * step, direction[1] * step), {
          coalesceKey: `nudge:${selectedNodeIds.join(",")}`,
        });
      }}
      onNodeMouseEnter={(_event, node) => hoverNode(node.id)}
      onNodeMouseLeave={() => hoverNode(null)}
      // Right-click (or the context-menu key on a focused line) opens the line's menu, as in Visio.
      onEdgeClick={(event, edge) => {
        if (event.shiftKey || event.metaKey || event.ctrlKey) toggleSelectedEdge(edge.id);
      }}
      // Right-click a box (or several selected), or the empty canvas, for their menu, as in Visio.
      onNodeContextMenu={(event, node) => {
        if (readOnly) return;
        event.preventDefault();
        closeEdgeMenu();
        // On a box that's already selected the selection stays (the menu acts on all of it); otherwise it's selected.
        if (!useDiagramStore.getState().selectedNodeIds.includes(node.id)) setSelection([node.id]);
        // From the keyboard (the context-menu key, Shift+F10) there's no pointer: the menu opens by the box instead.
        const fromKeyboard = event.clientX === 0 && event.clientY === 0;
        const box = (event.currentTarget as Element).getBoundingClientRect();
        const point = fromKeyboard ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : { x: event.clientX, y: event.clientY };
        openCanvasMenu("node", point.x, point.y, screenToFlowPosition(point), section.id);
      }}
      onSelectionContextMenu={(event) => {
        if (readOnly) return;
        event.preventDefault();
        closeEdgeMenu();
        openCanvasMenu("node", event.clientX, event.clientY, screenToFlowPosition({ x: event.clientX, y: event.clientY }), section.id);
      }}
      onPaneContextMenu={(event) => {
        if (readOnly) return;
        event.preventDefault();
        closeEdgeMenu();
        openCanvasMenu("pane", event.clientX, event.clientY, screenToFlowPosition({ x: event.clientX, y: event.clientY }), section.id);
      }}
      onEdgeContextMenu={(event, edge) => {
        if (readOnly) return;
        event.preventDefault();
        closeCanvasMenu();
        // On one of several selected lines, they stay selected (its Delete removes them all).
        const store = useDiagramStore.getState();
        if (selectedEdgeIdsOf(store).includes(edge.id)) useDiagramStore.setState({ selectedEdgeId: edge.id });
        else setSelectedEdge(edge.id);
        // From the keyboard there's no pointer: the menu opens by the line instead.
        const fromKeyboard = event.clientX === 0 && event.clientY === 0;
        const box = (event.currentTarget as Element).getBoundingClientRect();
        openEdgeMenu(edge.id, fromKeyboard ? box.left + box.width / 2 : event.clientX, fromKeyboard ? box.top + box.height / 2 : event.clientY);
      }}
      onEdgeDoubleClick={(event, edge) => {
        if (readOnly) return;
        event.stopPropagation();
        setSelectedEdge(edge.id);
        startEditingEdge(edge.id);
      }}
      onConnect={handleConnect}
      onConnectEnd={handleConnectEnd}
      onEdgesChange={handleEdgesChange}
      onBeforeDelete={handleBeforeDelete}
      onPaneClick={handlePaneClick}
      colorMode={colorMode}
      onNodesChange={handleNodesChange}
      onNodeDragStart={handleNodeDragStart}
      onNodeDrag={handleNodeDrag}
      onNodeDragStop={handleNodeDragStop}
      deleteKeyCode={readOnly ? null : ["Backspace", "Delete"]}
      nodesDraggable={!readOnly}
      nodesConnectable={!readOnly}
      // A selected line's ends are moved with its own handles (`ConnectionEdge`): they work with touch, stay the same
      // size at any zoom, and sit on lines drawn side by side.
      edgesReconnectable={false}
      selectionMode={SelectionMode.Partial}
      // Shift-drag on empty canvas draws a selection box, as before, but no longer takes presses on boxes and
      // handles: React Flow's selection key starts a box wherever it's pressed, so Shift couldn't start a drag (to
      // keep it straight) or a resize (to keep proportions). With Shift held, dragging the canvas selects instead of
      // panning, and only from the canvas itself.
      selectionKeyCode={null}
      selectionOnDrag={shiftDown}
      panOnDrag={!shiftDown}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      minZoom={MIN_ZOOM}
      maxZoom={MAX_ZOOM}
      // Boxes keep their place in front or behind when selected, as in Visio, so Bring to front and Send to back
      // show at once instead of after the selection is cleared.
      elevateNodesOnSelect={false}
      // Shift-click adds a box to the selection or takes it out, as it does a line (and as the panel says), besides
      // React Flow's Cmd (Mac) or Ctrl. Shift-dragging on the canvas still draws a selection box.
      multiSelectionKeyCode={MULTI_SELECT_KEYS}
      onlyRenderVisibleElements={!renderEverything}
    >
      <InitialView />
      {grid !== "off" && (
        <Background gap={gridSize} variant={grid === "lines" ? BackgroundVariant.Lines : BackgroundVariant.Dots} lineWidth={grid === "lines" ? 0.5 : undefined} />
      )}
      {!presenting && <Rulers guides={section.guides} />}
      <PixelGuides />
      {!presenting && <ZoomBar />}
      <ZoomKeys />
      {wide && !presenting && <MiniMap pannable zoomable />}
      {section.nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
          <div className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-xl border border-zinc-200 bg-white/90 p-6 text-center text-sm text-zinc-600 shadow-sm backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/90 dark:text-zinc-400">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
              <Icon name="layers" className="h-5 w-5" />
            </span>
            <div>
              {section.parent ? (
                <>
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100">What is {section.name} made of?</p>
                  <p className="mt-1">
                    Draw its internal design: the modules, services and stores inside it, and how they connect.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100">This tab is empty</p>
                  <p className="mt-1">Start with a container to group your components, or drag items in from the panel.</p>
                </>
              )}
            </div>
            {readOnly ? (
              <p className="text-xs text-zinc-500">Switch to Edit to add something.</p>
            ) : (
            <div className="flex flex-wrap justify-center gap-2">
              {neighbourCount > 0 && (
                <button
                  type="button"
                  title="Draw what this component talks to at L1, then design the inside and connect it to them"
                  className="inline-flex basis-full items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-700"
                  onClick={addL1ContextAndShow}
                >
                  <Icon name="layers" />
                  Start from its {neighbourCount} L1 neighbour{neighbourCount === 1 ? "" : "s"}
                </button>
              )}
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
                onClick={() => {
                  const center = paneCenter();
                  addContainer({ x: center.x - 160, y: center.y - 32 });
                }}
              >
                <Icon name="plus" />
                Container
              </button>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
                onClick={() => {
                  const center = paneCenter();
                  addBlock({ x: center.x - 70, y: center.y - 28 });
                }}
              >
                <Icon name="plus" />
                Component
              </button>
            </div>
            )}
            <p className="hidden text-xs text-zinc-400 pointer-fine:block">
              Or press <kbd className="rounded border border-zinc-300 px-1 font-mono dark:border-zinc-700">C</kbd> /{" "}
              <kbd className="rounded border border-zinc-300 px-1 font-mono dark:border-zinc-700">B</kbd>, and{" "}
              <kbd className="rounded border border-zinc-300 px-1 font-mono dark:border-zinc-700">?</kbd> for all shortcuts
            </p>
          </div>
        </div>
      )}
      <EdgeMenu />
      <CanvasMenu view={section.id} />
      <GrabHoles />
    </ReactFlow>
  );
}
