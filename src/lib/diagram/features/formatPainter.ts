import type { BlockNodeData, ContainerNodeData, DiagramEdge, DiagramNode, FreeLine, TextNodeData } from "../types";

/**
 * Visio's Format Painter, and Office's Copy/Paste Formatting (Ctrl/⌘+Shift+C, then Ctrl/⌘+Shift+V): a box's or a
 * line's look, without its words, put onto others. What's copied depends on what it came from; pasting sets only
 * what the target can show: a component's colour goes onto a container too, but its shape only onto components.
 */
export interface CopiedStyle {
  /** From a box: its look by kind. */
  node?: {
    kind: DiagramNode["data"]["kind"];
    colorKey?: string;
    shape?: BlockNodeData["shape"];
    /** A component's text (where its name goes too), outline and turn. */
    block?: Pick<BlockNodeData, (typeof BLOCK_STYLE)[number]>;
    container?: Pick<ContainerNodeData, "headerPosition" | "headerAlign" | "outlineColor" | "outlineStyle">;
    text?: Pick<TextNodeData, "fontSize" | "align" | "bold">;
    /** From a free line: its ends, colour, weight and dashes (not which way it runs). */
    line?: Omit<FreeLine, "start">;
  };
  /** From a line. */
  edge?: Pick<DiagramEdge, "direction" | "style" | "shape" | "color" | "weight" | "arrowhead" | "startMark" | "endMark">;
}

const EDGE_STYLE = ["direction", "style", "shape", "color", "weight", "arrowhead", "startMark", "endMark"] as const;
const CONTAINER_STYLE = ["headerPosition", "headerAlign", "outlineColor", "outlineStyle"] as const;
const TEXT_STYLE = ["fontSize", "align", "bold"] as const;
const BLOCK_STYLE = ["textColor", "fontSize", "bold", "italic", "outlineColor", "outlineStyle", "rotation", "labelPlace", "labelOffset"] as const;

function pick<T extends object, K extends keyof T>(item: T, keys: readonly K[]): Pick<T, K> {
  const picked = {} as Pick<T, K>;
  for (const key of keys) picked[key] = item[key];
  return picked;
}

export function styleOfNode(node: DiagramNode): CopiedStyle {
  const data = node.data;
  if (data.kind === "text" && data.line) {
    const { start: _start, ...look } = data.line;
    void _start;
    return { node: { kind: "text", line: look } };
  }
  if (data.kind === "text") return { node: { kind: "text", text: pick(data, TEXT_STYLE) } };
  if (data.kind === "container") {
    return { node: { kind: "container", colorKey: data.colorKey, container: pick(data, CONTAINER_STYLE) } };
  }
  return { node: { kind: "block", colorKey: data.colorKey, shape: data.shape, block: pick(data, BLOCK_STYLE) } };
}

export function styleOfEdge(edge: DiagramEdge): CopiedStyle {
  return { edge: pick(edge, EDGE_STYLE) };
}

/** Writes `patch` over `target`, removing fields `patch` has as undefined (the default look). */
function assign<T extends object>(target: T, patch: Partial<T>): T {
  const next = { ...target };
  for (const [key, value] of Object.entries(patch) as [keyof T, T[keyof T] | undefined][]) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next;
}

/** `node` with the copied look, or the node itself when there's nothing it can take. */
export function paintNode(node: DiagramNode, style: CopiedStyle): DiagramNode {
  const from = style.node;
  if (!from) return node;
  const data = node.data;
  let next: DiagramNode["data"] = data;
  if (data.kind === "text" && data.line) {
    // A line takes only another line's look.
    if (from.line) next = { ...data, line: { start: data.line.start, ...from.line } };
  } else if (data.kind === "text") {
    if (from.text) next = assign(data, from.text);
  } else if (data.kind === "container") {
    // A colour from a component or a container; the frame's look only from a container.
    if (from.kind !== "text") next = assign(data, { colorKey: from.colorKey });
    if (from.container) next = assign(next as ContainerNodeData, from.container);
    // A component's outline suits a container's frame.
    if (from.block) next = assign(next as ContainerNodeData, { outlineColor: from.block.outlineColor, outlineStyle: from.block.outlineStyle });
  } else if (from.kind !== "text") {
    next = assign(data, { colorKey: from.colorKey });
    if (from.kind === "block") next = assign(next as BlockNodeData, { shape: from.shape, ...from.block });
  }
  return next === data || JSON.stringify(next) === JSON.stringify(data) ? node : ({ ...node, data: next } as DiagramNode);
}

/** `edge` with the copied line look, or the edge itself when nothing changes. */
export function paintEdge(edge: DiagramEdge, style: CopiedStyle): DiagramEdge {
  if (!style.edge) return edge;
  const next = assign(edge, style.edge);
  return JSON.stringify(next) === JSON.stringify(edge) ? edge : next;
}
