import { create } from "zustand";
import type { Position } from "@/lib/diagram/types";

/**
 * A drag of one of several selected lines, shared so the others move with it (`ConnectionEdge`): each moves its own
 * run nearest where the drag started that runs the same way, by as much, or (without runs) its middle.
 */
export interface GroupDrag {
  /** The line being dragged. */
  leader: string;
  /** Every edit of the drag, the leader's and the others', is recorded under this, so it undoes as one step. */
  key: string;
  /** Where the drag started, in canvas coordinates. */
  start: Position;
  /** The way the dragged run moves, or null when the leader moves its middle (curved and straight lines). */
  axis: "x" | "y" | null;
  /** How far the leader has moved so far, snapped as it was. */
  delta: Position;
}

export const useGroupDrag = create<{ drag: GroupDrag | null }>()(() => ({ drag: null }));

export function setGroupDrag(drag: GroupDrag | null) {
  useGroupDrag.setState({ drag });
}

/** How far `point` is from the piece of line from `a` to `b`. */
export function distanceToPiece(point: Position, a: Position, b: Position): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length)) : 0;
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}
