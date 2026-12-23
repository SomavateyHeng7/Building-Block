import type { ConnectionSide, Position } from "../types";

/**
 * Lines that go around boxes. A connection is first drawn as usual; only when that line would cross another
 * component is it routed instead: right angles through the gaps between boxes, with as few turns as it can,
 * leaving and entering its ends square to their sides. Worked out as the diagram is drawn; nothing is saved.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How far a routed line runs straight out of (and into) a box before it may turn. */
const STUB = 18;
/** How far a routed line keeps clear of the boxes it goes around. */
const CLEARANCE = 12;
/** What a turn costs, in pixels of line: a longer line with fewer turns reads more easily. */
const TURN = 48;
/** How much more a run along a box's margin costs than one down the middle of a gap. */
const HUG = 1.1;
/** Past this many boxes in the way, routing is left out (a line is never worth a slow frame). */
const MAX_OBSTACLES = 80;

const DIRECTIONS: Record<ConnectionSide, Position> = {
  right: { x: 1, y: 0 },
  left: { x: -1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

/**
 * The points along an SVG path made of M, L, Q and C commands (as React Flow's paths are), curves sampled, and A
 * (a line's hops, taken as straight), so the line can be tested against boxes.
 */
export function samplePath(d: string): Position[] {
  const tokens = d.match(/[MLQCA]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  const points: Position[] = [];
  let command = "M";
  let index = 0;
  const next = () => {
    const x = Number(tokens[index++]);
    const y = Number(tokens[index++]);
    return { x, y };
  };
  const SAMPLES = 12;
  while (index < tokens.length) {
    if (/^[MLQCA]$/i.test(tokens[index])) command = tokens[index++].toUpperCase();
    if (index >= tokens.length) break;
    const from = points[points.length - 1];
    if (command === "A") {
      // A line hop (`layout/hops.ts`): a small half circle, close enough to a straight piece to its end.
      index += 5;
      points.push(next());
    } else if (command === "M" || command === "L" || !from) {
      points.push(next());
    } else if (command === "Q") {
      const control = next();
      const to = next();
      for (let step = 1; step <= SAMPLES; step++) {
        const t = step / SAMPLES;
        const u = 1 - t;
        points.push({ x: u * u * from.x + 2 * u * t * control.x + t * t * to.x, y: u * u * from.y + 2 * u * t * control.y + t * t * to.y });
      }
    } else {
      const c1 = next();
      const c2 = next();
      const to = next();
      for (let step = 1; step <= SAMPLES; step++) {
        const t = step / SAMPLES;
        const u = 1 - t;
        points.push({
          x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * to.x,
          y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y,
        });
      }
    }
  }
  return points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
}

/** Whether the segment from `a` to `b` passes through the inside of `rect` (touching its outline doesn't count). */
export function segmentHitsRect(a: Position, b: Position, rect: Rect): boolean {
  const left = rect.x;
  const right = rect.x + rect.width;
  const top = rect.y;
  const bottom = rect.y + rect.height;
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clips: [number, number][] = [
    [-dx, a.x - left],
    [dx, right - a.x],
    [-dy, a.y - top],
    [dy, bottom - a.y],
  ];
  for (const [p, q] of clips) {
    if (p === 0) {
      if (q <= 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }
  return t1 - t0 > 1e-6;
}

/** Whether a line through `points` crosses any of `rects`. */
export function lineHits(points: readonly Position[], rects: readonly Rect[]): boolean {
  for (let i = 1; i < points.length; i++) {
    for (const rect of rects) if (segmentHitsRect(points[i - 1], points[i], rect)) return true;
  }
  return false;
}

const inflate = (rect: Rect, by: number): Rect => ({ x: rect.x - by, y: rect.y - by, width: rect.width + 2 * by, height: rect.height + 2 * by });

const strictlyInside = (point: Position, rect: Rect) =>
  point.x > rect.x && point.x < rect.x + rect.width && point.y > rect.y && point.y < rect.y + rect.height;

/** A small binary heap of [cost, state] pairs, cheapest first. */
class Heap {
  private items: [number, number][] = [];
  get size() {
    return this.items.length;
  }
  push(item: [number, number]) {
    const items = this.items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent][0] <= items[i][0]) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }
  pop(): [number, number] {
    const items = this.items;
    const top = items[0];
    const last = items.pop()!;
    if (items.length) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < items.length && items[l][0] < items[smallest][0]) smallest = l;
        if (r < items.length && items[r][0] < items[smallest][0]) smallest = r;
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i], items[smallest]];
        i = smallest;
      }
    }
    return top;
  }
}

const uniqueSorted = (values: number[]) => [...new Set(values.map((value) => Math.round(value * 2) / 2))].sort((a, b) => a - b);

/** Drops points that lie on a straight run between their neighbours (and repeated points). */
function simplify(points: Position[]): Position[] {
  const out: Position[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - point.x) < 0.01 && Math.abs(last.y - point.y) < 0.01) continue;
    if (out.length >= 2) {
      const before = out[out.length - 2];
      const collinear =
        (Math.abs(before.x - last.x) < 0.01 && Math.abs(last.x - point.x) < 0.01) ||
        (Math.abs(before.y - last.y) < 0.01 && Math.abs(last.y - point.y) < 0.01);
      if (collinear) out[out.length - 1] = point;
      else out.push(point);
    } else out.push(point);
  }
  return out;
}

/**
 * Whether a line's usual path is in the way of the components, so it should go around them. A line already going
 * around (`routed`) counts as blocked until its path clears every component by `keep` px: dragging a box along the
 * edge of a line then doesn't flip it between the two routes pixel by pixel.
 */
export function pathBlocked(points: readonly Position[], obstacles: readonly Rect[], routed: boolean, keep: number): boolean {
  if (!obstacles.length) return false;
  const margin = routed ? keep : 0;
  const boxes = margin ? obstacles.map((box) => ({ x: box.x - margin, y: box.y - margin, width: box.width + 2 * margin, height: box.height + 2 * margin })) : obstacles;
  return lineHits(points, boxes);
}

export interface RouteEnds {
  source: Position;
  sourceSide: ConnectionSide;
  target: Position;
  targetSide: ConnectionSide;
}

/**
 * A right-angled route from `source` to `target` around `obstacles`, as the corner points of the line (both ends
 * included), or null when there's none to be had. Searches a grid made of the boxes' outlines (kept clear by a
 * margin) and the gaps between them, so the line runs down the middle of a gap when it passes between two boxes.
 */
export function routeAround({ source, sourceSide, target, targetSide }: RouteEnds, obstacles: readonly Rect[]): Position[] | null {
  const out = DIRECTIONS[sourceSide];
  const into = DIRECTIONS[targetSide];
  const start = { x: source.x + out.x * STUB, y: source.y + out.y * STUB };
  const end = { x: target.x + into.x * STUB, y: target.y + into.y * STUB };

  // Boxes near the line: those far outside the area between its ends can't be in the way of a sensible route.
  const reach = 400;
  const area = {
    x: Math.min(start.x, end.x) - reach,
    y: Math.min(start.y, end.y) - reach,
    width: Math.abs(start.x - end.x) + 2 * reach,
    height: Math.abs(start.y - end.y) + 2 * reach,
  };
  const blocks = obstacles
    .map((rect) => inflate(rect, CLEARANCE))
    .filter(
      (rect) =>
        rect.x < area.x + area.width &&
        rect.x + rect.width > area.x &&
        rect.y < area.y + area.height &&
        rect.y + rect.height > area.y &&
        // A box so close that an end starts inside its margin can't be routed around: it's let through.
        !strictlyInside(start, rect) &&
        !strictlyInside(end, rect),
    );
  if (blocks.length > MAX_OBSTACLES) return null;

  let xs = [start.x, end.x];
  let ys = [start.y, end.y];
  for (const rect of blocks) {
    xs.push(rect.x, rect.x + rect.width);
    ys.push(rect.y, rect.y + rect.height);
  }
  xs = uniqueSorted(xs);
  ys = uniqueSorted(ys);
  // The middle of every gap, and a lane outside everything.
  const middles = (values: number[]) => values.slice(1).map((value, i) => (value + values[i]) / 2);
  xs = uniqueSorted([...xs, ...middles(xs), xs[0] - 40, xs[xs.length - 1] + 40]);
  ys = uniqueSorted([...ys, ...middles(ys), ys[0] - 40, ys[ys.length - 1] + 40]);

  // Lanes right along a box's margin cost a little more, so a line runs down the middle of a gap when it can.
  const edgeXs = new Set(blocks.flatMap((rect) => [rect.x, rect.x + rect.width].map((value) => Math.round(value * 2) / 2)));
  const edgeYs = new Set(blocks.flatMap((rect) => [rect.y, rect.y + rect.height].map((value) => Math.round(value * 2) / 2)));

  const width = xs.length;
  const height = ys.length;
  const free = (point: Position) => !blocks.some((rect) => strictlyInside(point, rect));
  const open = new Uint8Array(width * height);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) open[j * width + i] = free({ x: xs[i], y: ys[j] }) ? 1 : 0;

  const startI = xs.indexOf(Math.round(start.x * 2) / 2);
  const startJ = ys.indexOf(Math.round(start.y * 2) / 2);
  const endI = xs.indexOf(Math.round(end.x * 2) / 2);
  const endJ = ys.indexOf(Math.round(end.y * 2) / 2);
  if (startI < 0 || startJ < 0 || endI < 0 || endJ < 0) return null;
  open[startJ * width + startI] = 1;
  open[endJ * width + endI] = 1;

  // States are (cell, heading): 0 right, 1 left, 2 down, 3 up.
  const steps = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const headingOf = (direction: Position) => (direction.x > 0 ? 0 : direction.x < 0 ? 1 : direction.y > 0 ? 2 : 3);
  const firstHeading = headingOf(out);
  // The last run goes into the target, against the target side's outward direction.
  const lastHeading = headingOf({ x: -into.x, y: -into.y });

  const states = width * height * 4;
  const cost = new Float64Array(states).fill(Infinity);
  const from = new Int32Array(states).fill(-1);
  const guess = (i: number, j: number) => Math.abs(xs[i] - end.x) + Math.abs(ys[j] - end.y);
  const heap = new Heap();
  const first = (startJ * width + startI) * 4 + firstHeading;
  cost[first] = 0;
  heap.push([guess(startI, startJ), first]);

  let goal = -1;
  while (heap.size) {
    const [, state] = heap.pop();
    const heading = state % 4;
    const cell = (state - heading) / 4;
    const i = cell % width;
    const j = (cell - i) / width;
    if (i === endI && j === endJ) {
      goal = state;
      break;
    }
    const here = cost[state];
    for (let next = 0; next < 4; next++) {
      // No doubling back on itself.
      if ((next ^ 1) === heading && next >> 1 === heading >> 1) continue;
      const ni = i + steps[next][0];
      const nj = j + steps[next][1];
      if (ni < 0 || nj < 0 || ni >= width || nj >= height) continue;
      if (!open[nj * width + ni]) continue;
      // The run between two grid points mustn't cut through a box either (only its middle can be inside one).
      if (!free({ x: (xs[i] + xs[ni]) / 2, y: (ys[j] + ys[nj]) / 2 })) continue;
      let step = Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j]);
      if (nj === j ? edgeYs.has(ys[j]) : edgeXs.has(xs[i])) step *= HUG;
      if (next !== heading) step += TURN;
      if (ni === endI && nj === endJ && next !== lastHeading) step += TURN;
      const nextState = (nj * width + ni) * 4 + next;
      if (here + step < cost[nextState]) {
        cost[nextState] = here + step;
        from[nextState] = state;
        heap.push([here + step + guess(ni, nj), nextState]);
      }
    }
  }
  if (goal < 0) return null;

  const cells: Position[] = [];
  for (let state = goal; state >= 0; state = from[state]) {
    const cell = (state - (state % 4)) / 4;
    const i = cell % width;
    cells.push({ x: xs[i], y: ys[(cell - i) / width] });
  }
  cells.reverse();
  return simplify([source, ...cells, target]);
}

/**
 * An SVG path along `points` with its corners rounded (by up to `radius`, less where a run is short), and the
 * point halfway along it, where the label goes.
 */
export function roundedPath(points: readonly Position[], radius: number): { path: string; labelX: number; labelY: number } {
  const length = (a: Position, b: Position) => Math.hypot(b.x - a.x, b.y - a.y);
  let d = `M ${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const before = points[i - 1];
    const corner = points[i];
    const after = points[i + 1];
    const r = Math.min(radius, length(before, corner) / 2, length(corner, after) / 2);
    const inLength = length(before, corner) || 1;
    const outLength = length(corner, after) || 1;
    const enter = { x: corner.x - ((corner.x - before.x) / inLength) * r, y: corner.y - ((corner.y - before.y) / inLength) * r };
    const leave = { x: corner.x + ((after.x - corner.x) / outLength) * r, y: corner.y + ((after.y - corner.y) / outLength) * r };
    d += ` L ${enter.x},${enter.y} Q ${corner.x},${corner.y} ${leave.x},${leave.y}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x},${last.y}`;

  const total = points.slice(1).reduce((sum, point, i) => sum + length(points[i], point), 0);
  let left = total / 2;
  let label = points[0];
  for (let i = 1; i < points.length; i++) {
    const run = length(points[i - 1], points[i]);
    if (run >= left) {
      const t = run ? left / run : 0;
      label = { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t };
      break;
    }
    left -= run;
  }
  return { path: d, labelX: label.x, labelY: label.y };
}

/**
 * The run of a routed line that its drag dot moves, and the line with that run moved by `bend` (only across the
 * run: a sideways run moves up and down, an upright one left and right). It's the run halfway along the line, or
 * the longest one when that's a run out of a box, which always stays square to its side. The dot, and the label,
 * go in the middle of the run. Without a run to move, the line is returned as it is.
 */
export function moveMiddleRun(points: readonly Position[], bend?: Position): { points: Position[]; label: Position } {
  const length = (a: Position, b: Position) => Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
  const inner = points.slice(1, -2).map((_, k) => k + 1);
  if (!inner.length) {
    const { labelX, labelY } = roundedPath(points, 0);
    return { points: [...points], label: { x: labelX, y: labelY } };
  }
  const total = points.slice(1).reduce((sum, point, i) => sum + length(points[i], point), 0);
  let walked = 0;
  let halfway = -1;
  for (let i = 0; i < points.length - 1; i++) {
    walked += length(points[i], points[i + 1]);
    if (walked >= total / 2) {
      halfway = i;
      break;
    }
  }
  const run = inner.includes(halfway) ? halfway : inner.reduce((best, i) => (length(points[i], points[i + 1]) > length(points[best], points[best + 1]) ? i : best));
  const moved = points.map((point) => ({ ...point }));
  const across = points[run].y === points[run + 1].y ? { x: 0, y: bend?.y ?? 0 } : { x: bend?.x ?? 0, y: 0 };
  for (const i of [run, run + 1]) {
    moved[i].x += across.x;
    moved[i].y += across.y;
  }
  return { points: moved, label: { x: (moved[run].x + moved[run + 1].x) / 2, y: (moved[run].y + moved[run + 1].y) / 2 } };
}
