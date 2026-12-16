import { create } from "zustand";
import { lineHits, samplePath, type Rect } from "@/lib/diagram/layout/avoid";
import type { DiagramEdge } from "@/lib/diagram/types";

/**
 * Dropping a component on a line puts it in the middle (Visio's connector splitting): A→B becomes A→new→B. While a
 * component that could go in a line is dragged, lines let it pass instead of going around it, and the line it
 * would go in is highlighted. Kept outside the diagram: it's what's on screen, not part of the file.
 */
export const useSplice = create<{ dragging: string | null; edgeId: string | null }>()(() => ({ dragging: null, edgeId: null }));

export function setSpliceDrag(dragging: string | null, edgeId: string | null = null) {
  const current = useSplice.getState();
  if (current.dragging !== dragging || current.edgeId !== edgeId) useSplice.setState({ dragging, edgeId });
}

/**
 * The line that goes through the middle of `box` (a canvas box), as drawn on screen, other than those joined to
 * `nodeId`: the top-most when several do. "The middle" is the inner half of the box each way, so a line that only
 * clips a corner isn't taken.
 */
export function connectionThrough(box: Rect, nodeId: string, edges: readonly DiagramEdge[]): string | null {
  const middle = { x: box.x + box.width / 4, y: box.y + box.height / 4, width: box.width / 2, height: box.height / 2 };
  for (let i = edges.length - 1; i >= 0; i--) {
    const edge = edges[i];
    if (edge.source === nodeId || edge.target === nodeId) continue;
    const drawn = document.querySelector<SVGPathElement>(`.react-flow__edge[data-id="${CSS.escape(edge.id)}"] path.react-flow__edge-path`);
    const d = drawn?.getAttribute("d");
    if (d && lineHits(samplePath(d), [middle])) return edge.id;
  }
  return null;
}
