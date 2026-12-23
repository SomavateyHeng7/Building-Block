import { describe, expect, it } from "vitest";
import { lineHits, moveMiddleRun, pathBlocked, roundedPath, routeAround, samplePath, segmentHitsRect, type Rect } from "@/lib/diagram/layout/avoid";
import type { Position } from "@/lib/diagram/types";

const inBox = (point: Position, rect: Rect) =>
  point.x > rect.x && point.x < rect.x + rect.width && point.y > rect.y && point.y < rect.y + rect.height;

/** Every run of a route is horizontal or vertical. */
const rightAngled = (points: Position[]) => points.slice(1).every((point, i) => point.x === points[i].x || point.y === points[i].y);

describe("samplePath", () => {
  it("reads a line's hops as straight pieces, so a hopped line is still found under a box", () => {
    expect(samplePath("M 0,50 L 75,50 A 5,5 0 0 1 85,50 L 200,50")).toEqual([
      { x: 0, y: 50 },
      { x: 75, y: 50 },
      { x: 85, y: 50 },
      { x: 200, y: 50 },
    ]);
  });

  it("reads straight runs and samples curves", () => {
    expect(samplePath("M 0,0 L 10,0 L 10,20")).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 20 },
    ]);
    const curve = samplePath("M0,0 C 0,50 100,50 100,0");
    expect(curve[0]).toEqual({ x: 0, y: 0 });
    expect(curve.at(-1)).toEqual({ x: 100, y: 0 });
    expect(Math.max(...curve.map((point) => point.y))).toBeGreaterThan(30);
  });
});

describe("segmentHitsRect", () => {
  const rect = { x: 10, y: 10, width: 20, height: 20 };
  it("finds a segment through a box, not one that misses or only touches it", () => {
    expect(segmentHitsRect({ x: 0, y: 20 }, { x: 40, y: 20 }, rect)).toBe(true);
    expect(segmentHitsRect({ x: 0, y: 0 }, { x: 40, y: 0 }, rect)).toBe(false);
    expect(segmentHitsRect({ x: 0, y: 10 }, { x: 40, y: 10 }, rect)).toBe(false);
    expect(segmentHitsRect({ x: 0, y: 20 }, { x: 5, y: 20 }, rect)).toBe(false);
  });
});

describe("routeAround", () => {
  it("goes around a box between the two ends, square to their sides", () => {
    // A on the left, B on the right, a box straight between them.
    const blocker = { x: 200, y: 60, width: 120, height: 80 };
    const route = routeAround(
      { source: { x: 100, y: 100 }, sourceSide: "right", target: { x: 420, y: 100 }, targetSide: "left" },
      [blocker],
    )!;
    expect(route).not.toBeNull();
    expect(route[0]).toEqual({ x: 100, y: 100 });
    expect(route.at(-1)).toEqual({ x: 420, y: 100 });
    expect(rightAngled(route)).toBe(true);
    expect(lineHits(route, [blocker])).toBe(false);
    // Leaves to the right and comes in from the left.
    expect(route[1].y).toBe(100);
    expect(route[1].x).toBeGreaterThan(100);
    expect(route.at(-2)!.y).toBe(100);
    expect(route.at(-2)!.x).toBeLessThan(420);
  });

  it("runs down the gap between two boxes rather than around both", () => {
    const top = { x: 200, y: 0, width: 100, height: 80 };
    const bottom = { x: 200, y: 120, width: 100, height: 80 };
    const route = routeAround(
      { source: { x: 100, y: 40 }, sourceSide: "right", target: { x: 400, y: 160 }, targetSide: "left" },
      [top, bottom],
    )!;
    expect(lineHits(route, [top, bottom])).toBe(false);
    // The middle of the 40 px gap.
    expect(route.some((point) => point.y === 100)).toBe(true);
  });

  it("never passes through a box, even with several in the way", () => {
    const boxes = [
      { x: 150, y: 0, width: 60, height: 300 },
      { x: 300, y: -100, width: 60, height: 250 },
      { x: 300, y: 200, width: 60, height: 200 },
    ];
    const route = routeAround({ source: { x: 50, y: 100 }, sourceSide: "right", target: { x: 500, y: 100 }, targetSide: "left" }, boxes)!;
    expect(route).not.toBeNull();
    expect(rightAngled(route)).toBe(true);
    expect(lineHits(route, boxes)).toBe(false);
    for (const point of route) for (const box of boxes) expect(inBox(point, box)).toBe(false);
  });
});

describe("roundedPath", () => {
  it("rounds the corners and puts the label halfway along", () => {
    const { path, labelX, labelY } = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
      10,
    );
    expect(path).toBe("M 0,0 L 90,0 Q 100,0 100,10 L 100,100");
    expect([labelX, labelY]).toEqual([100, 0]);
  });
});

describe("moveMiddleRun", () => {
  // Out of A to the right, down past a box, along, and up into B from below (as routeAround gives: each run
  // square to the next).
  const route = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 80 },
  ];

  it("puts the dot in the middle of the run halfway along, and moves that run across only", () => {
    const still = moveMiddleRun(route);
    expect(still.points).toEqual(route);
    expect(still.label).toEqual({ x: 110, y: 100 });

    const moved = moveMiddleRun(route, { x: 30, y: 40 });
    expect(moved.points).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 140 },
      { x: 200, y: 140 },
      { x: 200, y: 80 },
    ]);
    expect(moved.label).toEqual({ x: 110, y: 140 });
  });

  it("never moves the runs out of the boxes", () => {
    const moved = moveMiddleRun(route, { x: 30, y: 40 });
    expect(moved.points[0]).toEqual(route[0]);
    expect(moved.points[1].y).toBe(route[1].y);
    expect(moved.points.at(-1)).toEqual(route.at(-1));
  });
});

describe("going around steadily", () => {
  // A level line at y = 0 from x = 0 to 300, and a box whose top edge is at y = 6 (just below the line).
  const line = [{ x: 0, y: 0 }, { x: 300, y: 0 }];
  const box = { x: 100, y: 6, width: 80, height: 60 };

  it("a line going straight only goes around once it actually crosses a box", () => {
    expect(pathBlocked(line, [box], false, 12)).toBe(false);
    expect(pathBlocked(line, [{ ...box, y: -10 }], false, 12)).toBe(true);
  });

  it("a line already going around keeps doing so until its path is clearly free", () => {
    // 6 px clear: not enough to go back.
    expect(pathBlocked(line, [box], true, 12)).toBe(true);
    // 20 px clear: it goes back to the usual path.
    expect(pathBlocked(line, [{ ...box, y: 20 }], true, 12)).toBe(false);
  });

  it("is never blocked with nothing near", () => {
    expect(pathBlocked(line, [], true, 12)).toBe(false);
  });
});
