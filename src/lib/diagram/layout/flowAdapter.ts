import {
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  MarkerType,
  type Edge,
  type Node,
  type Position as Side,
} from "@xyflow/react";
import { CHANGE_COLORS, type ChangeMarks } from "../features/compare";
import { parentsFirst } from "./layout";
import { parallelShifts, type EndShift } from "./routing";
import type { DiagramEdge, DiagramNode, DiagramNodeData, Position } from "../types";

export type FlowNode = Node<DiagramNodeData>;

/** What the custom connection line (`ConnectionEdge`) needs beyond React Flow's own edge fields. */
export interface ConnectionEdgeData extends Record<string, unknown> {
  shape: NonNullable<DiagramEdge["shape"]>;
  bend?: Position;
  /** How far each run of a right-angled line is moved (`DiagramEdge.runs`). */
  runs?: number[];
  /** How far the first and last runs are moved (`DiagramEdge.endRuns`). */
  endRuns?: [number, number];
  /** How far the caption is moved off the middle of the line (`DiagramEdge.labelOffset`). */
  labelOffset?: Position;
  /** Set when other connections would be drawn on top of this one: how far to move each end clear of them. */
  shift?: EndShift;
}

export type FlowEdge = Edge<ConnectionEdgeData, "connection">;

// The flow node last made for each diagram node, reused while the node, its selection and its mark are the same.
const flowNodeCache = new WeakMap<DiagramNode, { selected: boolean; className: string | undefined; flow: FlowNode }>();

/**
 * React Flow needs parents before their children, so containers are listed first, outer ones before the
 * containers nested in them (React Flow also draws a child above its parent). With `marks`, changed
 * nodes get a `bb-change-*` class that outlines and tags them (see globals.css).
 *
 * **Why the cache and `measured`:** React Flow rebuilds its record of every node object it hasn't seen before, and
 * without `measured` it forgets where that node's connection dots are, hiding its connections until it measures
 * the node again. Rebuilding every node on each frame of a drag made every connection on the tab unmount and
 * remount, measuring its label each time: a few frames a second on big diagrams. Unchanged nodes now keep their
 * object, and changed ones say their size (already known) so their dots are kept.
 */
export function toFlowNodes(nodes: DiagramNode[], selectedIds: ReadonlySet<string>, marks?: ChangeMarks | null): FlowNode[] {
  const ordered = [
    ...parentsFirst(nodes.filter((node) => node.type === "container")),
    ...nodes.filter((node) => node.type !== "container"),
  ];
  return ordered.map((node) => {
    const selected = selectedIds.has(node.id);
    const className = marks?.nodes.has(node.id) ? `bb-change bb-change-${marks.nodes.get(node.id)}` : undefined;
    const cached = flowNodeCache.get(node);
    if (cached && cached.selected === selected && cached.className === className) return cached.flow;
    const flow: FlowNode = {
      id: node.id,
      type: node.type,
      position: node.position,
      width: node.size.width,
      height: node.size.height,
      measured: { width: node.size.width, height: node.size.height },
      // No `extent: "parent"`: components can be dragged out of their container (see dropIntoContainers).
      parentId: node.parentId,
      zIndex: node.zIndex,
      selected,
      className,
      // The name a screen reader gives the box when focus lands on it (the live region says the rest).
      ariaLabel:
        node.type === "text"
          ? `Text: ${node.data.label.slice(0, 80) || "empty"}`
          : `${node.data.label || "Untitled"}, ${node.type === "container" ? "container" : "component"}`,
      data: node.data,
    };
    flowNodeCache.set(node, { selected, className, flow });
    return flow;
  });
}

/**
 * With `previous` (the nodes the flow nodes were made from), an unchanged node keeps its object, so undo
 * history shares it instead of keeping a copy of the whole tab per step.
 */
export function fromFlowNodes(flowNodes: FlowNode[], previous: readonly DiagramNode[] = []): DiagramNode[] {
  const byId = new Map(previous.map((node) => [node.id, node]));
  return flowNodes.map((node) => {
    const width = node.width ?? node.measured?.width ?? 160;
    const height = node.height ?? node.measured?.height ?? 80;
    const old = byId.get(node.id);
    if (
      old &&
      old.type === node.type &&
      old.position === node.position &&
      old.size.width === width &&
      old.size.height === height &&
      old.parentId === node.parentId &&
      old.zIndex === node.zIndex &&
      old.data === node.data
    ) {
      return old;
    }
    return {
      id: node.id,
      type: node.type as DiagramNode["type"],
      position: node.position,
      size: { width, height },
      parentId: node.parentId,
      zIndex: node.zIndex,
      data: node.data,
    };
  });
}

/**
 * Undo key for a burst of moves or resizes of the same nodes. Sorted, so the drag itself and the
 * re-parenting at its end produce the same key (and one undo step) whatever order the ids come in.
 */
export function historyKey(kind: "move" | "resize", ids: string[]): string {
  return `${kind}:${[...ids].sort().join(",")}`;
}

/** What a connection says on the canvas: "Orders · REST", or whichever half exists. */
export function connectionCaption(edge: Pick<DiagramEdge, "label" | "protocol">): string {
  return [edge.label, edge.protocol].filter(Boolean).join(" · ");
}

/** The caption with its step number in front ("2. Orders · REST"), when step numbers are shown. */
export function numberedCaption(edge: Pick<DiagramEdge, "label" | "protocol" | "step">, numbered: boolean): string {
  const caption = connectionCaption(edge);
  if (!numbered || edge.step === undefined) return caption;
  return caption ? `${edge.step}. ${caption}` : String(edge.step);
}

/**
 * With `marks`, changed connections are drawn in their change's colour. With `numbered`, each connection's step
 * number is shown in front of its text. Connections that would lie on top of each other are moved apart.
 */
/** Each weight's stroke width in canvas pixels. */
export const LINE_WEIGHTS = { thin: 1, normal: 1.75, thick: 3, heavy: 4.5 } as const;

export function toFlowEdges(
  edges: DiagramEdge[],
  /** The selected connection, or every selected one. */
  selected: string | null | ReadonlySet<string>,
  dark: boolean,
  marks?: ChangeMarks | null,
  numbered = false,
  /** Node id → name, so a connection can be named by its ends. */
  names?: ReadonlyMap<string, string>,
): FlowEdge[] {
  const shifts = parallelShifts(edges);
  const isSelected = (id: string) => (typeof selected === "string" || selected === null ? id === selected : selected.has(id));
  return edges.map((edge) => {
    const change = marks?.edges.get(edge.id);
    // A comparison's colours win over the line's own while it's shown.
    const color = change ? CHANGE_COLORS[change] : (edge.color ?? (dark ? "#a1a1aa" : "#52525b"));
    const direction = edge.direction ?? "forward";
    const weight = LINE_WEIGHTS[edge.weight ?? "normal"];
    const width = isSelected(edge.id) || change ? Math.max(weight + 0.75, 2.5) : weight;
    // Markers are sized in line widths, so they're scaled back to grow only a little with a thicker line.
    const size = Math.round(16 * Math.sqrt(1.75 / width) * 10) / 10;
    const marker = { type: edge.arrowhead === "open" ? MarkerType.Arrow : MarkerType.ArrowClosed, color, width: size, height: size };
    const caption = numberedCaption(edge, numbered);
    const shift = shifts.get(edge.id);
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceSide ?? null,
      targetHandle: edge.targetSide ?? null,
      type: "connection",
      ariaLabel: `Connection from ${names?.get(edge.source) ?? "a component"} to ${names?.get(edge.target) ?? "a component"}${caption ? `: ${caption}` : ""}`,
      data: { shape: edge.shape ?? "step", ...(edge.bend ? { bend: edge.bend } : {}), ...(edge.runs ? { runs: edge.runs } : {}), ...(edge.endRuns ? { endRuns: edge.endRuns } : {}), ...(edge.labelOffset ? { labelOffset: edge.labelOffset } : {}), ...(shift ? { shift } : {}) },
      selected: isSelected(edge.id),
      interactionWidth: 24,
      label: caption || undefined,
      labelBgPadding: [6, 3] as [number, number],
      labelBgBorderRadius: 4,
      // Explicit colours, not React Flow's CSS variables: image export renders outside the canvas, where those are undefined.
      labelStyle: { fontSize: 11, fontWeight: 500, fill: dark ? "#e4e4e7" : "#18181b" },
      labelBgStyle: { fill: dark ? "#18181b" : "#ffffff", fillOpacity: 1, stroke: change ? color : dark ? "#3f3f46" : "#d4d4d8" },
      markerEnd: direction === "none" ? undefined : marker,
      markerStart: direction === "both" ? marker : undefined,
      style: {
        stroke: isSelected(edge.id) ? "#2563eb" : color,
        strokeWidth: width,
        strokeDasharray: edge.style === "dashed" ? `${Math.round(weight * 4)} ${Math.round(weight * 3)}` : undefined,
      },
    };
  });
}

export interface LineEnds {
  sourceX: number;
  sourceY: number;
  sourcePosition: Side;
  targetX: number;
  targetY: number;
  targetPosition: Side;
}

/**
 * A connection's SVG path and its middle (where the label and the bend dot go). Without a bend each shape is
 * drawn as React Flow draws it. A bend moves the middle: the right-angle line moves its middle segment there,
 * and the curved and straight lines pass through it.
 */
export function connectionPath(ends: LineEnds, shape: ConnectionEdgeData["shape"], bend?: Position) {
  const borderRadius = 5;
  const draw = (): [string, number, number] => {
    if (shape === "curved") return getBezierPath(ends).slice(0, 3) as [string, number, number];
    if (shape === "straight") return getStraightPath(ends).slice(0, 3) as [string, number, number];
    return getSmoothStepPath({ ...ends, borderRadius }).slice(0, 3) as [string, number, number];
  };
  const [path, labelX, labelY] = draw();
  if (!bend || (!bend.x && !bend.y)) return { path, labelX, labelY };

  const x = labelX + bend.x;
  const y = labelY + bend.y;
  const { sourceX, sourceY, targetX, targetY } = ends;
  if (shape === "step") {
    const [bent, bentX, bentY] = getSmoothStepPath({ ...ends, borderRadius, centerX: x, centerY: y });
    return { path: bent, labelX: bentX, labelY: bentY };
  }
  if (shape === "straight") return { path: `M ${sourceX},${sourceY} L ${x},${y} L ${targetX},${targetY}`, labelX: x, labelY: y };
  // A quadratic curve passes through its middle when the control point is twice as far from the chord's middle.
  const controlX = 2 * x - (sourceX + targetX) / 2;
  const controlY = 2 * y - (sourceY + targetY) / 2;
  return { path: `M ${sourceX},${sourceY} Q ${controlX},${controlY} ${targetX},${targetY}`, labelX: x, labelY: y };
}
