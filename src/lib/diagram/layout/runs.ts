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
