import type { Position } from "../types";

/**
 * Line hops (Visio's line jumps): where two lines cross, one hops over the other in a small half circle, so two
 * crossing lines don't read as a junction. Of two crossing pieces, the more sideways one hops (so a right-angled
 * line's sideways run hops over an upright one, and a slanted line over a steeper one); when they slope the same,
 * the line with the lower id does. Curves are hopped over but never hop themselves: a half circle on a curve looks
 * like a kink.
 */

/** The radius of a hop, in canvas pixels. */
export const HOP_RADIUS = 5;

/** A line as drawn: its corners (or, for a curve, points along it), and whether it hops (false for curves). */
export interface DrawnLine {
  points: readonly Position[];
  hops: boolean;
}

/** One straight piece of a line, as indexed for `hopsAgainst`. */
interface Piece {
  a: Position;
  b: Position;
  owner: string;
  hops: boolean;
  /** How sideways the piece is: 1 flat, 0 upright. */
  flat: number;
  /** How far from each end a crossing has to be to count: clear of real corners and ends, none at a curve's samples. */
  marginA: number;
  marginB: number;
}

/** Lines' pieces, by grid cell, so a line only looks at pieces near it: built once per change, searched by every line. */
export interface LineIndex {
  cells: Map<string, Piece[]>;
}

const CELL = 200;

/** Indexes every piece of `lines` (by owner id) for `hopsAgainst`. */
export function indexLines(lines: Readonly<Record<string, DrawnLine>>): LineIndex {
  const cells = new Map<string, Piece[]>();
  for (const [owner, line] of Object.entries(lines)) {
    const { points } = line;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 0.01) continue;
      // A curve's own sample points aren't corners: a crossing there still counts.
      const corner = (n: number) => line.hops || n === 0 || n === points.length - 1;
      const piece: Piece = {
        a,
        b,
        owner,
        hops: line.hops,
        flat: Math.abs(b.x - a.x) / length,
        marginA: corner(i) ? HOP_RADIUS : 0,
        marginB: corner(i + 1) ? HOP_RADIUS : 0,
      };
      for (const cell of cellsOf(a, b)) {
        const list = cells.get(cell);
        if (list) list.push(piece);
        else cells.set(cell, [piece]);
      }
    }
  }
  return { cells };
}

function* cellsOf(a: Position, b: Position): Generator<string> {
  for (let column = Math.floor(Math.min(a.x, b.x) / CELL); column <= Math.floor(Math.max(a.x, b.x) / CELL); column++) {
    for (let row = Math.floor(Math.min(a.y, b.y) / CELL); row <= Math.floor(Math.max(a.y, b.y) / CELL); row++) yield `${column},${row}`;
  }
}

/** Whether this piece is the one that hops where it crosses `other`. */
function hopsOver(flat: number, owner: string, other: Piece): boolean {
  if (!other.hops) return true;
  if (Math.abs(flat - other.flat) > 0.01) return flat > other.flat;
  return owner < other.owner;
}

/**
 * For each piece of line `owner`'s `points` (by index), how far along it (from its start) it hops over the other
 * lines in `index`. A hop keeps clear of the piece's corners (`corner`, their rounding) and of the other piece's
 * corners and ends, so it never sits on a bend or where a line meets a box; hops too close to each other become one.
 */
export function hopsAgainst(points: readonly Position[], index: LineIndex, owner: string, corner = 5): Map<number, number[]> {
  const hops = new Map<number, number[]>();
  if (!index.cells.size) return hops;
  const clear = corner + HOP_RADIUS + 1;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length <= 2 * clear) continue;
    const flat = Math.abs(dx) / length;
    const seen = new Set<Piece>();
    const along: number[] = [];
    for (const cell of cellsOf(a, b)) {
      for (const other of index.cells.get(cell) ?? []) {
        if (other.owner === owner || seen.has(other)) continue;
        seen.add(other);
        if (!hopsOver(flat, owner, other)) continue;
        const ex = other.b.x - other.a.x;
        const ey = other.b.y - other.a.y;
        const cross = dx * ey - dy * ex;
        if (Math.abs(cross) < 1e-9) continue;
        const qx = other.a.x - a.x;
        const qy = other.a.y - a.y;
        const t = (qx * ey - qy * ex) / cross;
        const u = (qx * dy - qy * dx) / cross;
        const otherLength = Math.hypot(ex, ey);
        const at = t * length;
        const onOther = u * otherLength;
        if (at <= clear || at >= length - clear) continue;
        // Half-open at a curve's sample points, so a crossing exactly on one counts once.
        const fromA = other.marginA ? onOther > other.marginA : onOther >= 0;
        const fromB = other.marginB ? onOther < otherLength - other.marginB : onOther < otherLength;
        if (fromA && fromB) along.push(at);
      }
    }
    if (!along.length) continue;
    along.sort((p, q) => p - q);
    const kept: number[] = [];
    for (const at of along) if (!kept.length || at - kept[kept.length - 1] >= 2 * HOP_RADIUS + 2) kept.push(round(at));
    hops.set(i, kept);
  }
  return hops;
}

/** `hopsAgainst` for a line and a list of other lines (right-angled or straight, so they hop too). */
export function hopsFor(points: readonly Position[], others: readonly (readonly Position[])[], corner = 5): Map<number, number[]> {
  const lines: Record<string, DrawnLine> = {};
  others.forEach((line, n) => (lines[`other${n}`] = { points: line, hops: true }));
  // The line itself ("") sorts before the others, so it hops where they slope the same.
  return hopsAgainst(points, indexLines(lines), "", corner);
}

function round(value: number) {
  return Math.round(value * 100) / 100;
}

/**
 * The SVG path of a line with rounded corners (as `roundedPath` draws it) and a hop at each of `hops` (from
 * `hopsAgainst`: distances along each piece). Hops bulge upwards whichever way the piece goes (to the left on an
 * upright piece).
 */
export function hoppedPath(points: readonly Position[], radius: number, hops: ReadonlyMap<number, number[]>): string {
  const length = (a: Position, b: Position) => Math.hypot(b.x - a.x, b.y - a.y);
  let d = `M ${points[0].x},${points[0].y}`;
  const hopsAlong = (i: number) => {
    const distances = hops.get(i);
    if (!distances) return;
    const a = points[i];
    const b = points[i + 1];
    const size = length(a, b) || 1;
    const ux = (b.x - a.x) / size;
    const uy = (b.y - a.y) / size;
    // Sweep 1 (clockwise on screen) bulges to the left of the way the piece goes: up when it goes right.
    const sweep = Math.abs(ux) > 0.01 ? (ux > 0 ? 1 : 0) : uy < 0 ? 1 : 0;
    const at = (distance: number) => `${round(a.x + ux * distance)},${round(a.y + uy * distance)}`;
    for (const distance of distances) {
      d += ` L ${at(distance - HOP_RADIUS)} A ${HOP_RADIUS},${HOP_RADIUS} 0 0 ${sweep} ${at(distance + HOP_RADIUS)}`;
    }
  };
  for (let i = 1; i < points.length - 1; i++) {
    const before = points[i - 1];
    const corner = points[i];
    const after = points[i + 1];
    const r = Math.min(radius, length(before, corner) / 2, length(corner, after) / 2);
    const inLength = length(before, corner) || 1;
    const outLength = length(corner, after) || 1;
    const enter = { x: corner.x - ((corner.x - before.x) / inLength) * r, y: corner.y - ((corner.y - before.y) / inLength) * r };
    const leave = { x: corner.x + ((after.x - corner.x) / outLength) * r, y: corner.y + ((after.y - corner.y) / outLength) * r };
    hopsAlong(i - 1);
    d += ` L ${enter.x},${enter.y} Q ${corner.x},${corner.y} ${leave.x},${leave.y}`;
  }
  hopsAlong(points.length - 2);
  const last = points[points.length - 1];
  return `${d} L ${last.x},${last.y}`;
}
