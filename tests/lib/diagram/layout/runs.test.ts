import { describe, expect, it } from "vitest";
import { getSmoothStepPath, Position as Side } from "@xyflow/react";
import { applyRuns, corners, isSideways, movableRuns, runMiddle, runsBetween, stepCorners } from "@/lib/diagram/layout/runs";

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
