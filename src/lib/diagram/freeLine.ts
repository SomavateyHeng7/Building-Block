import type { FreeLineStart, Position, Size } from "./types";

/**
 * A free line (`TextNodeData.line`) is kept as a box with the line drawn corner to corner, inset by `LINE_PAD` so a
 * level or upright line still has a box to grab. These turn the two ends into that box and back.
 */
export const LINE_PAD = 8;
/** A new free line: a short arrow, left to right. */
export const NEW_LINE_SIZE: Size = { width: 160, height: 2 * LINE_PAD };

/** The ends of a free line in its box, from its start corner: `start` first. */
export function freeLineEnds(start: FreeLineStart, size: Size): { start: Position; end: Position } {
  const left = LINE_PAD;
  const top = LINE_PAD;
  const right = Math.max(LINE_PAD, size.width - LINE_PAD);
  const bottom = Math.max(LINE_PAD, size.height - LINE_PAD);
  const corner = (name: FreeLineStart): Position => ({
    x: name.endsWith("left") ? left : right,
    y: name.startsWith("top") ? top : bottom,
  });
  return { start: corner(start), end: corner(OPPOSITE[start]) };
}

const OPPOSITE: Record<FreeLineStart, FreeLineStart> = {
  "top-left": "bottom-right",
  "bottom-right": "top-left",
  "top-right": "bottom-left",
  "bottom-left": "top-right",
};

/** The box (top-left `position`, `size`) and start corner of a free line from `start` to `end`, in the same coordinates. */
export function freeLineBox(start: Position, end: Position): { position: Position; size: Size; start: FreeLineStart } {
  const position = { x: Math.round(Math.min(start.x, end.x) - LINE_PAD), y: Math.round(Math.min(start.y, end.y) - LINE_PAD) };
  const size = {
    width: Math.max(2 * LINE_PAD, Math.round(Math.abs(end.x - start.x) + 2 * LINE_PAD)),
    height: Math.max(2 * LINE_PAD, Math.round(Math.abs(end.y - start.y) + 2 * LINE_PAD)),
  };
  const corner = `${start.y <= end.y ? "top" : "bottom"}-${start.x <= end.x ? "left" : "right"}` as FreeLineStart;
  // A level line is drawn from top-left (or top-right) whichever way it was pulled; keep its direction.
  const flat = Math.abs(end.y - start.y) < 1;
  return { position, size, start: flat ? (start.x <= end.x ? "top-left" : "top-right") : corner };
}

/**
 * With Shift, Visio keeps a line level, upright or at 45°: `end` moved onto the nearest of those from `start`.
 */
export function straightened(start: Position, end: Position): Position {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const length = Math.hypot(dx, dy);
  return { x: Math.round(start.x + Math.cos(angle) * length), y: Math.round(start.y + Math.sin(angle) * length) };
}
