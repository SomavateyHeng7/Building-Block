import type { Position } from "../types";

/**
 * The straight runs of a right-angled line, each movable on its own (as in Visio): a sideways run moves up and down,
 * an upright one left and right. A line stores how far each of its movable runs is moved (`DiagramEdge.runs`), in
 * order along the line, as offsets from where it's drawn by default, so a moved run stays moved when components
 * move. The first and last runs are never moved: they leave and enter the boxes square to their sides.
 */

const same = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** Drops repeated points and points on a straight run between their neighbours. */
export function corners(points: readonly Position[]): Position[] {
  const out: Position[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && same(last.x, point.x) && same(last.y, point.y)) continue;
    if (out.length >= 2) {
      const before = out[out.length - 2];
      if ((same(before.x, last.x) && same(last.x, point.x)) || (same(before.y, last.y) && same(last.y, point.y))) {
        out[out.length - 1] = point;
        continue;
      }
    }
    out.push({ ...point });
  }
  return out;
}

/** The corner points of a right-angled path as React Flow draws it (`getSmoothStepPath`: corners are the Q controls). */
export function stepCorners(d: string): Position[] {
  const tokens = d.match(/[MLQ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  const points: Position[] = [];
  let last: Position | undefined;
  for (let i = 0; i < tokens.length; ) {
    const command = tokens[i++].toUpperCase();
    const read = () => ({ x: Number(tokens[i++]), y: Number(tokens[i++]) });
    if (command === "M") points.push(read());
    else if (command === "L") last = read();
    else if (command === "Q") {
      points.push(read());
      last = read();
    }
  }
  if (last) points.push(last);
  return corners(points);
}

/** The indexes of the runs that can move (run `i` goes from point `i` to point `i + 1`): all but the first and last. */
export function movableRuns(points: readonly Position[]): number[] {
  return Array.from({ length: Math.max(0, points.length - 3) }, (_, k) => k + 1);
}

/** Whether run `i` is sideways (it moves up and down) rather than upright (it moves left and right). */
export const isSideways = (points: readonly Position[], i: number) => same(points[i].y, points[i + 1].y);

/** A line's shape as its runs in order, across (h) or up and down (v): "hvh" for a right-angled line with one bend. */
export function lineShapeKey(points: readonly Position[]): string {
  return points.slice(1).map((_, i) => (isSideways(points, i) ? "h" : "v")).join("");
}

/**
 * Whether moved runs fit the line as it's routed now: made for this shape (`runsShape`), or, from older files
 * without one, as many as the line has.
 */
export function runsFit(points: readonly Position[], runs: readonly number[] | undefined, runsShape: string | undefined): boolean {
  if (runsShape) return runsShape === lineShapeKey(points);
  return !runs?.length || runs.length === movableRuns(points).length;
}

/** The line with each movable run moved by its offset in `runs`; runs without one stay where they are. */
export function applyRuns(points: readonly Position[], runs?: readonly number[]): Position[] {
  const moved = points.map((point) => ({ ...point }));
  if (!runs?.length) return moved;
  movableRuns(points).forEach((i, k) => {
    const offset = runs[k] ?? 0;
    if (!offset) return;
    const axis = isSideways(points, i) ? "y" : "x";
    moved[i][axis] += offset;
    moved[i + 1][axis] += offset;
  });
  return moved;
}

/**
 * The offsets that turn `base` into `current` (the same line, its runs moved), or null when they aren't the same
 * shape of line. Used to keep how a line looks when it's first moved run by run.
 */
export function runsBetween(base: readonly Position[], current: readonly Position[]): number[] | null {
  if (base.length !== current.length) return null;
  return movableRuns(base).map((i) => {
    const axis = isSideways(base, i) ? "y" : "x";
    return Math.round(current[i][axis] - base[i][axis]);
  });
}

/** The middle of run `i`, where its handle goes. */
export const runMiddle = (points: readonly Position[], i: number): Position => ({
  x: (points[i].x + points[i + 1].x) / 2,
  y: (points[i].y + points[i + 1].y) / 2,
});

/** How long the piece kept square to a box's side is when the run leaving (or entering) it is moved off. */
export const END_STUB = 16;

/** The axis a run moves along: a sideways run moves on y, an upright one on x. */
const acrossAxis = (a: Position, b: Position): "x" | "y" => (same(a.y, b.y) ? "y" : "x");

/** The point `length` along the run from `from` towards `to`, at most halfway. */
function stubFrom(from: Position, to: Position): Position {
  const run = Math.hypot(to.x - from.x, to.y - from.y);
  const length = Math.min(END_STUB, run / 2);
  if (!run) return { ...from };
  return { x: from.x + ((to.x - from.x) / run) * length, y: from.y + ((to.y - from.y) / run) * length };
}

/**
 * The line with its first and last runs moved across themselves by `endRuns` (as in Visio): a short stub stays
 * square to the box's side, and the run moves off it, joined by a new piece, so the line stays right-angled. A line
 * of one run moves by the first offset, with a stub at each end. `at[i]` is where run `i` of the given line starts
 * in the result (run `i` goes from `points[at[i]]` to `points[at[i] + 1]`).
 */
export function applyEndRuns(points: readonly Position[], endRuns?: readonly [number, number]): { points: Position[]; at: number[] } {
  let out = points.map((point) => ({ ...point }));
  const count = points.length - 1;
  let at = Array.from({ length: Math.max(0, count) }, (_, i) => i);
  if (count < 1 || !endRuns) return { points: out, at };
  const single = count === 1;
  const [first, last] = [endRuns[0] ?? 0, single ? 0 : (endRuns[1] ?? 0)];

  if (last) {
    const end = out.length - 1;
    const axis = acrossAxis(out[end - 1], out[end]);
    const stub = stubFrom(out[end], out[end - 1]);
    out[end - 1] = { ...out[end - 1], [axis]: out[end - 1][axis] + last };
    out = [...out.slice(0, end), { ...stub, [axis]: stub[axis] + last }, stub, out[end]];
  }
  if (first) {
    const axis = acrossAxis(out[0], out[1]);
    const stub = stubFrom(out[0], out[1]);
    const moved = (point: Position) => ({ ...point, [axis]: point[axis] + first });
    if (single) {
      const back = stubFrom(out[1], out[0]);
      out = [out[0], stub, moved(stub), moved(back), back, out[1]];
    } else {
      out = [out[0], stub, moved(stub), moved(out[1]), ...out.slice(2)];
    }
    at = at.map((i) => i + 2);
  }
  return { points: out, at };
}

/**
 * Where a run being dragged lands: `value`, its position across itself, pulled onto the nearest of `targets` (the
 * line's other runs and ends, the centres of components, its own starting place) within `reach`, as Visio does, so
 * a line can be made exactly straight or lined up without hunting for the pixel.
 */
export function snapRun(value: number, targets: readonly number[], reach: number): number {
  let best = value;
  let distance = reach;
  for (const target of targets) {
    const gap = Math.abs(target - value);
    if (gap <= distance) {
      best = target;
      distance = gap;
    }
  }
  return best;
}

/**
 * Where a point on a line (its label) goes once the line's first and last runs are moved (`applyEndRuns`): the same
 * place along the same run, so a caption stays on the run it was on rather than jumping to another.
 */
export function followRun(points: readonly Position[], point: Position, moved: { points: readonly Position[]; at: readonly number[] }): Position {
  let best = 0;
  let bestT = 0;
  let distance = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = length ? Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / length)) : 0;
    const gap = Math.hypot(a.x + (b.x - a.x) * t - point.x, a.y + (b.y - a.y) * t - point.y);
    if (gap < distance) {
      distance = gap;
      best = i;
      bestT = t;
    }
  }
  const from = moved.points[moved.at[best]];
  const to = moved.points[moved.at[best] + 1];
  if (!from || !to) return { ...point };
  return { x: from.x + (to.x - from.x) * bestT, y: from.y + (to.y - from.y) * bestT };
}
