import type { Position } from "@/lib/diagram/types";

/** A caption's box, roughly, with room for a handle around it (canvas pixels). */
export interface CaptionBox {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
}

/**
 * Where a run's handle goes: its middle, or, when the caption covers that, the first place along the run clear of the
 * caption (a quarter of the way along, as a last resort, when the caption is longer than the run).
 */
export function clearOfCaption(from: Position, to: Position, caption: CaptionBox | null): Position {
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const covered = (point: Position) =>
    !!caption && Math.abs(point.x - caption.x) < caption.halfWidth && Math.abs(point.y - caption.y) < caption.halfHeight;
  if (!caption || !covered(middle)) return middle;
  const sideways = Math.abs(from.y - to.y) < 0.01;
  const axis = sideways ? "x" : "y";
  const half = sideways ? caption.halfWidth : caption.halfHeight;
  const low = Math.min(from[axis], to[axis]);
  const high = Math.max(from[axis], to[axis]);
  for (const place of [caption[axis] - half, caption[axis] + half].sort((p, q) => Math.abs(p - middle[axis]) - Math.abs(q - middle[axis]))) {
    if (place > low && place < high) return { ...middle, [axis]: place };
  }
  return { x: (from.x + middle.x) / 2, y: (from.y + middle.y) / 2 };
}

