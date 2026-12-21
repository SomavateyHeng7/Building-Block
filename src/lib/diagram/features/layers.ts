import type { DiagramNode, Layer } from "../types";

/** The most layers a diagram keeps; more than a handful are hard to keep track of anyway. */
export const MAX_LAYERS = 20;
export const MAX_LAYER_NAME = 40;

function layerOf(node: DiagramNode, layers: readonly Layer[] | undefined): Layer | undefined {
  return node.layer ? layers?.find((layer) => layer.id === node.layer) : undefined;
}

/** Whether a shape can't be moved, resized, turned or deleted: locked itself, or on a locked layer. */
export function isLocked(node: DiagramNode, layers: readonly Layer[] | undefined): boolean {
  return node.locked === true || layerOf(node, layers)?.locked === true;
}

/** The ids of the shapes that are locked (`isLocked`). */
export function lockedIds(nodes: readonly DiagramNode[], layers: readonly Layer[] | undefined): Set<string> {
  return new Set(nodes.filter((node) => isLocked(node, layers)).map((node) => node.id));
}

/**
 * The ids of the shapes not shown: those on a hidden layer, and everything inside a container that isn't shown
 * (a hidden container takes what's in it with it, as a Visio group does).
 */
export function hiddenIds(nodes: readonly DiagramNode[], layers: readonly Layer[] | undefined): Set<string> {
  const hidden = new Set<string>();
  if (!layers?.some((layer) => layer.hidden)) return hidden;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const memo = new Map<string, boolean>();
  const isHidden = (node: DiagramNode, seen: Set<string>): boolean => {
    const known = memo.get(node.id);
    if (known !== undefined) return known;
    let result = layerOf(node, layers)?.hidden === true;
    if (!result && node.parentId && !seen.has(node.parentId)) {
      const parent = byId.get(node.parentId);
      seen.add(node.id);
      result = !!parent && isHidden(parent, seen);
    }
    memo.set(node.id, result);
    return result;
  };
  for (const node of nodes) if (isHidden(node, new Set())) hidden.add(node.id);
  return hidden;
}

/** How many shapes are on each layer, on every tab and internal design. */
export function layerCounts(allNodes: readonly DiagramNode[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const node of allNodes) if (node.layer) counts.set(node.layer, (counts.get(node.layer) ?? 0) + 1);
  return counts;
}
