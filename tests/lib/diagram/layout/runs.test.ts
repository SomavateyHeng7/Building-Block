import { describe, expect, it } from "vitest";
import { getSmoothStepPath, Position as Side } from "@xyflow/react";
import { applyEndRuns, applyRuns, corners, END_STUB, followRun, isSideways, movableRuns, runMiddle, runsBetween, snapRun, stepCorners, lineShapeKey, runsFit } from "@/lib/diagram/layout/runs";

const step = (sx: number, sy: number, sourcePosition: Side, tx: number, ty: number, targetPosition: Side) =>
  getSmoothStepPath({ sourceX: sx, sourceY: sy, sourcePosition, targetX: tx, targetY: ty, targetPosition, borderRadius: 5 })[0];

describe("stepCorners", () => {
  it("reads the corners of React Flow's right-angled lines", () => {
    expect(stepCorners(step(0, 0, Side.Right, 200, 100, Side.Left))).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ]);
    expect(stepCorners(step(0, 0, Side.Right, 200, 0, Side.Left))).toEqual([
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ]);
    // Back round behind the source: five runs, three of them movable.
    const around = stepCorners(step(0, 0, Side.Right, -200, 100, Side.Left));
    expect(around).toHaveLength(6);
    expect(movableRuns(around)).toEqual([1, 2, 3]);
  });
});

describe("moving runs", () => {
  const line = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ];

  it("moves only the inner runs, each across itself", () => {
    expect(movableRuns(line)).toEqual([1]);
    expect(isSideways(line, 1)).toBe(false);
    expect(applyRuns(line, [30])).toEqual([
      { x: 0, y: 0 },
      { x: 130, y: 0 },
      { x: 130, y: 100 },
      { x: 200, y: 100 },
    ]);
    expect(runMiddle(applyRuns(line, [30]), 1)).toEqual({ x: 130, y: 50 });
    // Nothing to move on a line with one corner or none; offsets past the end are ignored.
    expect(movableRuns(line.slice(1))).toEqual([]);
    expect(applyRuns(line, [0, 99])).toEqual(line);
  });

  it("moves the corner two moved runs share both ways", () => {
    const zig = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 100 },
      { x: 150, y: 100 },
      { x: 150, y: 200 },
      { x: 200, y: 200 },
    ];
    const moved = applyRuns(zig, [10, 20, -10]);
    expect(moved[2]).toEqual({ x: 60, y: 120 });
    expect(moved[3]).toEqual({ x: 140, y: 120 });
    expect(moved.slice(1).every((point, i) => point.x === moved[i].x || point.y === moved[i].y)).toBe(true);
  });

  it("works out the offsets between a line and the same line moved", () => {
    expect(runsBetween(line, applyRuns(line, [-25]))).toEqual([-25]);
    expect(runsBetween(line, line.slice(1))).toBeNull();
  });

  it("drops repeated and in-line points", () => {
    expect(corners([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 5 }])).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 5 },
    ]);
  });
});

describe("moving the first and last runs", () => {
  const line = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ];
  const rightAngled = (points: { x: number; y: number }[]) =>
    points.slice(1).every((point, i) => point.x === points[i].x || point.y === points[i].y);

  it("leaves the line as it is without offsets", () => {
    expect(applyEndRuns(line)).toEqual({ points: line, at: [0, 1, 2] });
    expect(applyEndRuns(line, [0, 0]).points).toEqual(line);
  });

  it("keeps a stub square to the box and moves the first run off it", () => {
    const { points, at } = applyEndRuns(line, [30, 0]);
    expect(points).toEqual([
      { x: 0, y: 0 },
      { x: END_STUB, y: 0 },
      { x: END_STUB, y: 30 },
      { x: 100, y: 30 },
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ]);
    expect(at).toEqual([2, 3, 4]);
    expect(rightAngled(points)).toBe(true);
  });

  it("does the same at the far end, and both at once", () => {
    const { points, at } = applyEndRuns(line, [30, -20]);
    expect(points.at(-1)).toEqual({ x: 200, y: 100 });
    expect(points.at(-2)).toEqual({ x: 200 - END_STUB, y: 100 });
    expect(points.at(-3)).toEqual({ x: 200 - END_STUB, y: 80 });
    expect(points[at[2]]).toEqual({ x: 100, y: 80 });
    expect(rightAngled(points)).toBe(true);
  });

  it("moves an L-shaped line's two runs, which had nothing to move before", () => {
    const l = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    expect(movableRuns(l)).toEqual([]);
    const { points } = applyEndRuns(l, [20, 30]);
    expect(rightAngled(points)).toBe(true);
    expect(points[0]).toEqual({ x: 0, y: 0 });
    expect(points.at(-1)).toEqual({ x: 100, y: 100 });
    expect(points).toContainEqual({ x: 130, y: 20 });
  });

  it("moves a line of one run with a stub at each end", () => {
    const { points, at } = applyEndRuns([{ x: 0, y: 0 }, { x: 200, y: 0 }], [25, 99]);
    expect(points).toEqual([
      { x: 0, y: 0 },
      { x: END_STUB, y: 0 },
      { x: END_STUB, y: 25 },
      { x: 200 - END_STUB, y: 25 },
      { x: 200 - END_STUB, y: 0 },
      { x: 200, y: 0 },
    ]);
    expect(at).toEqual([2]);
  });

  it("keeps stubs within half of a short run", () => {
    const { points } = applyEndRuns([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 50 }], [10, 0]);
    expect(points[1]).toEqual({ x: 5, y: 0 });
  });
});

describe("snapping a dragged run", () => {
  it("lands on the nearest target within reach, or stays where it is", () => {
    expect(snapRun(103, [100, 140], 6)).toBe(100);
    expect(snapRun(103, [100, 105], 6)).toBe(105);
    expect(snapRun(120, [100, 140], 6)).toBe(120);
    expect(snapRun(120, [], 6)).toBe(120);
  });
});

describe("keeping a caption on its run", () => {
  const line = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ];

  it("stays in the middle of the middle run when the first run is moved", () => {
    const moved = applyEndRuns(line, [30, 0]);
    expect(followRun(line, { x: 100, y: 50 }, moved)).toEqual({ x: 100, y: 65 });
  });

  it("moves with a run it sits on", () => {
    const moved = applyEndRuns(line, [30, 0]);
    expect(followRun(line, { x: 50, y: 0 }, moved)).toEqual({ x: 50 + END_STUB / 2, y: 30 });
  });
});

describe("moved runs keep to the shape of line they were made for", () => {
  // Right, down, right: one bend each way ("hvh"), one movable run (the upright middle one).
  const zigzag = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 80 }, { x: 120, y: 80 }];
  // The same ends after the boxes moved so the line now leaves downwards: down, across, down ("vhv").
  const turned = [{ x: 0, y: 0 }, { x: 0, y: 40 }, { x: 120, y: 40 }, { x: 120, y: 80 }];

  it("names a line's shape by its runs", () => {
    expect(lineShapeKey(zigzag)).toBe("hvh");
    expect(lineShapeKey(turned)).toBe("vhv");
  });

  it("applies them while the line keeps that shape, and not once it's turned", () => {
    expect(runsFit(zigzag, [30], "hvh")).toBe(true);
    // Same number of runs, other shape: an offset meant for an upright run would move a level one.
    expect(runsFit(turned, [30], "hvh")).toBe(false);
  });

  it("reads older files (no shape) as before, when the number of runs fits", () => {
    expect(runsFit(zigzag, [30], undefined)).toBe(true);
    expect(runsFit(zigzag, [30, 10, 5], undefined)).toBe(false);
    expect(runsFit(zigzag, undefined, undefined)).toBe(true);
  });
});
