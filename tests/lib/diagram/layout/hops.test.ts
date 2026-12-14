import { describe, expect, it } from "vitest";
import { HOP_RADIUS, hoppedPath, hopsFor } from "@/lib/diagram/layout/hops";

const across = [
  { x: 0, y: 50 },
  { x: 200, y: 50 },
];
const down = (x: number) => [
  { x, y: 0 },
  { x, y: 100 },
];

describe("where a line hops", () => {
  it("hops a sideways run over another line's upright run", () => {
    expect([...hopsFor(across, [down(80)])]).toEqual([[0, [80]]]);
  });

  it("never hops the upright line, nor over sideways runs", () => {
    expect(hopsFor(down(80), [across]).size).toBe(0);
    expect(hopsFor(across, [[{ x: 0, y: 70 }, { x: 200, y: 70 }]]).size).toBe(0);
  });

  it("keeps clear of corners and of the other line's ends", () => {
    // Too near the run's own ends (its corners).
    expect(hopsFor(across, [down(4)]).size).toBe(0);
    // The other line ends on this one, or only just reaches it: a junction or a near miss, not a crossing.
    expect(hopsFor(across, [[{ x: 80, y: 0 }, { x: 80, y: 50 }]]).size).toBe(0);
    expect(hopsFor(across, [[{ x: 80, y: 0 }, { x: 80, y: 52 }]]).size).toBe(0);
  });

  it("orders hops along the run and merges ones too close to draw apart", () => {
    const leftwards = [...across].reverse();
    expect(hopsFor(leftwards, [down(40), down(120)]).get(0)).toEqual([120, 40]);
    expect(hopsFor(across, [down(80), down(84)]).get(0)).toEqual([80]);
  });
});

describe("drawing hops", () => {
  it("draws a half circle over the top, whichever way the run goes", () => {
    const right = hoppedPath(across, 5, new Map([[0, [80]]]));
    expect(right).toContain(`L ${80 - HOP_RADIUS},50 A ${HOP_RADIUS},${HOP_RADIUS} 0 0 1 ${80 + HOP_RADIUS},50`);
    const left = hoppedPath([...across].reverse(), 5, new Map([[0, [80]]]));
    expect(left).toContain(`L ${80 + HOP_RADIUS},50 A ${HOP_RADIUS},${HOP_RADIUS} 0 0 0 ${80 - HOP_RADIUS},50`);
  });

  it("puts hops on the right run of a line with corners", () => {
    const line = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 300, y: 100 },
    ];
    const d = hoppedPath(line, 5, new Map([[2, [200]]]));
    expect(d.startsWith("M 0,0 L 95,0 Q 100,0 100,5")).toBe(true);
    expect(d).toContain("A 5,5 0 0 1 205,100");
    expect(d.endsWith("L 300,100")).toBe(true);
  });
});
