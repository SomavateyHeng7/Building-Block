import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api";
import { containerInsets, suggestConnectionSides } from "./layout";
import type { TidyDirection } from "./autoLayout";
import type { DiagramEdge, DiagramNode } from "../types";

/**
 * The thorough layout, by ELK (the Eclipse Layout Kernel's layered algorithm, as yFiles and draw.io's ELK plug-in
 * use): it places every box at once, across containers, to keep connections short and crossing as little as it can.
 * Slower and larger than `tidyLayout`, so it's loaded only when asked for. Sizes of components stay as they are;
 * containers are sized round what's in them; connections are re-attached to the sides that face each other.
 */
export interface ElkOptions {
  direction: TidyDirection;
  /** Room between columns (or rows) of boxes. */
  spacing?: "compact" | "normal" | "roomy";
}

const SPACING = { compact: { across: 50, along: 24 }, normal: { across: 90, along: 40 }, roomy: { across: 140, along: 64 } };

type Elk = { layout: (graph: ElkNode) => Promise<ElkNode> };
let elk: Promise<Elk> | null = null;

/** ELK itself, loaded on first use (the bundled build: it runs on the page, so no worker file has to be served). */
function loadElk(): Promise<Elk> {
  elk ??= import("elkjs/lib/elk.bundled.js").then(
    ({ default: ELK }) => new ELK() as unknown as Elk,
    (error: unknown) => {
      // Forget a failed load, so the next try fetches it again instead of failing straight away.
      elk = null;
      throw error;
    },
  );
  return elk;
}

export async function elkLayout(nodes: DiagramNode[], edges: readonly DiagramEdge[], options: ElkOptions): Promise<{ nodes: DiagramNode[]; edges: DiagramEdge[] }> {
  const spacing = SPACING[options.spacing ?? "normal"];
  const known = new Set(nodes.map((node) => node.id));
  const containers = new Set(nodes.filter((node) => node.type === "container").map((node) => node.id));
  const parentOf = (node: DiagramNode) => (node.parentId && containers.has(node.parentId) ? node.parentId : undefined);
  const elkNode = (node: DiagramNode): ElkNode => {
    if (node.type !== "container") return { id: node.id, width: node.size.width, height: node.size.height };
    const insets = containerInsets(node.data.kind === "container" ? node.data : undefined);
    return {
      id: node.id,
      children: nodes.filter((child) => parentOf(child) === node.id).map(elkNode),
      layoutOptions: {
        "elk.padding": `[top=${insets.top + 8},left=${insets.left + 8},bottom=${insets.bottom + 8},right=${insets.right + 8}]`,
        "elk.nodeSize.constraints": "MINIMUM_SIZE",
        "elk.nodeSize.minimum": "(160, 100)",
      },
    };
  };
  const links: ElkExtendedEdge[] = edges
    .filter((edge) => known.has(edge.source) && known.has(edge.target) && edge.source !== edge.target)
    // A dashed connection is a loop-back or a side note: it shouldn't decide the order of the flow.
    .map((edge) => ({ id: edge.id, sources: [edge.source], targets: [edge.target], ...(edge.style === "dashed" ? { layoutOptions: { "elk.layered.priority.direction": "0" } } : {}) }));
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": options.direction === "LR" ? "RIGHT" : "DOWN",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.spacing.nodeNodeBetweenLayers": String(spacing.across),
      "elk.spacing.nodeNode": String(spacing.along),
      "elk.spacing.componentComponent": String(spacing.across),
      "elk.layered.spacing.edgeNodeBetweenLayers": String(Math.round(spacing.along / 2)),
      // Where nothing else decides, keep the order people had (top to bottom, left to right).
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
      "elk.separateConnectedComponents": "true",
    },
    children: [...nodes]
      .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
      .filter((node) => !parentOf(node))
      .map(elkNode),
    edges: links,
  };
  const laid = await (await loadElk()).layout(graph);

  // ELK gives positions relative to the parent, as the diagram keeps them.
  const placed = new Map<string, { x: number; y: number; width: number; height: number }>();
  const walk = (node: ElkNode) => {
    for (const child of node.children ?? []) {
      placed.set(child.id, { x: child.x ?? 0, y: child.y ?? 0, width: child.width ?? 0, height: child.height ?? 0 });
      walk(child);
    }
  };
  walk(laid);
  const laidOut = nodes.map((node) => {
    const at = placed.get(node.id);
    if (!at) return node;
    const position = { x: Math.round(at.x), y: Math.round(at.y) };
    return node.type === "container" ? { ...node, position, size: { width: Math.round(at.width), height: Math.round(at.height) } } : { ...node, position };
  });
  const tidied = edges.map((edge) => {
    if (!known.has(edge.source) || !known.has(edge.target)) return { ...edge };
    const { bend, runs, endRuns, labelOffset, ...rest } = edge;
    void bend;
    void runs;
    void endRuns;
    void labelOffset;
    return { ...rest, ...suggestConnectionSides(laidOut, edge.source, edge.target) };
  });
  return { nodes: laidOut, edges: tidied };
}
