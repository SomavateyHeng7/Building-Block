import type { Position } from "../types";

/**
 * Line hops (Visio's line jumps): where a sideways run of a right-angled line crosses an upright run of another, the
 * sideways one hops over it in a small half circle, so two crossing lines don't read as a junction. Only right-angled
 * runs hop and are hopped over; curves and slanted lines are left as they are.
 */

/** The radius of a hop, in canvas pixels. */
export const HOP_RADIUS = 5;

const same = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** Upright runs of lines, sorted by x, each with the line it belongs to: built once, searched by every line. */
export interface UprightIndex {
  xs: number[];
  runs: { x: number; top: number; bottom: number; owner: string }[];
}

/** Indexes the upright runs of `lines` (by owner id) for `hopsAgainst`. */
export function indexUprights(lines: Readonly<Record<string, readonly Position[]>>): UprightIndex {
  const runs: UprightIndex["runs"] = [];
  for (const [owner, line] of Object.entries(lines)) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      if (same(a.x, b.x) && !same(a.y, b.y)) runs.push({ x: a.x, top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y), owner });
    }
  }
  runs.sort((p, q) => p.x - q.x);
  return { xs: runs.map((run) => run.x), runs };
}

/** The first index in sorted `xs` whose value is above `value`. */
function firstAbove(xs: readonly number[], value: number): number {
  let low = 0;
  let high = xs.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (xs[mid] <= value) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * For each run of `points` (by index), the x positions where it hops over an upright run in `index` that isn't its
 * own line's (`owner`). A hop keeps clear of the run's corners (`corner`, their rounding) and of the other run's
 * ends, so it never sits on a bend or where a line meets a box; hops too close to each other become one.
 */
export function hopsAgainst(points: readonly Position[], index: UprightIndex, owner: string, corner = 5): Map<number, number[]> {
  const hops = new Map<number, number[]>();
  if (!index.runs.length) return hops;
  const clear = corner + HOP_RADIUS + 1;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (!same(a.y, b.y) || same(a.x, b.x)) continue;
    const left = Math.min(a.x, b.x) + clear;
    const right = Math.max(a.x, b.x) - clear;
    const xs: number[] = [];
    for (let k = firstAbove(index.xs, left); k < index.runs.length && index.runs[k].x < right; k++) {
      const up = index.runs[k];
      if (up.owner !== owner && a.y > up.top + HOP_RADIUS && a.y < up.bottom - HOP_RADIUS) xs.push(up.x);
    }
    if (!xs.length) continue;
    if (a.x > b.x) xs.reverse();
    const kept: number[] = [];
    for (const x of xs) if (!kept.length || Math.abs(x - kept[kept.length - 1]) >= 2 * HOP_RADIUS + 2) kept.push(x);
    hops.set(i, kept);
  }
  return hops;
}

/** `hopsAgainst` for a line and a list of other lines. */
export function hopsFor(points: readonly Position[], others: readonly (readonly Position[])[], corner = 5): Map<number, number[]> {
  const lines: Record<string, readonly Position[]> = {};
  others.forEach((line, n) => (lines[`other${n}`] = line));
  return hopsAgainst(points, indexUprights(lines), "", corner);
}

/**
 * The SVG path of a right-angled line with rounded corners (as `roundedPath` draws it) and a hop at each of `hops`
 * (from `hopsFor`). Hops bulge upwards whichever way the run goes.
 */
export function hoppedPath(points: readonly Position[], radius: number, hops: ReadonlyMap<number, number[]>): string {
  const length = (a: Position, b: Position) => Math.hypot(b.x - a.x, b.y - a.y);
  let d = `M ${points[0].x},${points[0].y}`;
  const hopsAlong = (i: number) => {
    const xs = hops.get(i);
    if (!xs) return;
    const y = points[i].y;
    const rightwards = points[i + 1].x > points[i].x;
    const step = rightwards ? HOP_RADIUS : -HOP_RADIUS;
    // Clockwise from the left (sweep 1) and anticlockwise from the right (sweep 0) both go over the top.
    for (const x of xs) d += ` L ${x - step},${y} A ${HOP_RADIUS},${HOP_RADIUS} 0 0 ${rightwards ? 1 : 0} ${x + step},${y}`;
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
