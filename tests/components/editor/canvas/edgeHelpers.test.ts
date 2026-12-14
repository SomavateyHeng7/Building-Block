import { describe, expect, it } from "vitest";
import type { FlowNode } from "@/lib/diagram/layout/flowAdapter";
import { boxesNear, componentBoxes, holesPath, readBoxes } from "@/components/editor/canvas/edges/componentBoxes";
import { hoppedLine, setDrawnLine, useDrawnLines } from "@/components/editor/canvas/edges/drawnLines";
import { clearOfCaption } from "@/components/editor/canvas/edges/handlePlacement";

const block = (id: string, x: number, y: number, parentId?: string): FlowNode =>
  ({ id, type: "block", position: { x, y }, width: 100, height: 50, ...(parentId ? { parentId } : {}), data: {} }) as unknown as FlowNode;
const container = (id: string, x: number, y: number): FlowNode =>
  ({ id, type: "container", position: { x, y }, width: 400, height: 300, data: {} }) as unknown as FlowNode;

describe("component boxes", () => {
  const nodes = [container("c", 1000, 1000), block("a", 0, 0), block("b", 20, 30, "c"), block("far", 5000, 5000)];

  it("puts boxes inside containers where they are on the canvas, and leaves containers out", () => {
    expect([...componentBoxes(nodes)]).toEqual([
      ["a", { x: 0, y: 0, width: 100, height: 50 }],
      ["b", { x: 1020, y: 1030, width: 100, height: 50 }],
      ["far", { x: 5000, y: 5000, width: 100, height: 50 }],
    ]);
  });

  it("gives a line only the boxes near it, without the ones it skips", () => {
    const area = { left: -50, top: -50, right: 1100, bottom: 1100 };
    expect(readBoxes(boxesNear(nodes, area, []))).toEqual([
      { x: 0, y: 0, width: 100, height: 50 },
      { x: 1020, y: 1030, width: 100, height: 50 },
    ]);
    expect(readBoxes(boxesNear(nodes, area, ["a", null]))).toEqual([{ x: 1020, y: 1030, width: 100, height: 50 }]);
    expect(boxesNear(nodes, { left: 2000, top: 2000, right: 3000, bottom: 3000 }, [])).toBe("");
  });

  it("answers the same question with the same string, so a line doesn't redraw for nothing", () => {
    const area = { left: -50, top: -50, right: 1100, bottom: 1100 };
    expect(boxesNear(nodes, area, [])).toBe(boxesNear([...nodes], area, []));
  });

  it("cuts a hole for each box in the grab strips' clip path", () => {
    expect(holesPath(nodes)).toBe(
      "M -1e7,-1e7 H 1e7 V 1e7 H -1e7 Z M 0,0 h 100 v 50 h -100 Z M 1020,1030 h 100 v 50 h -100 Z M 5000,5000 h 100 v 50 h -100 Z",
    );
  });
});

describe("lines shared for hops", () => {
  const across = [
    { x: 0, y: 50 },
    { x: 200, y: 50 },
  ];
  const down = [
    { x: 80, y: 0 },
    { x: 80, y: 100 },
  ];

  it("gathers lines that change together into one update", async () => {
    useDrawnLines.setState({ lines: {} });
    let updates = 0;
    const stop = useDrawnLines.subscribe(() => updates++);
    setDrawnLine("h", across);
    setDrawnLine("v", down);
    expect(updates).toBe(0);
    await Promise.resolve();
    expect(updates).toBe(1);
    expect(Object.keys(useDrawnLines.getState().lines)).toEqual(["h", "v"]);
    // The same corners again change nothing.
    setDrawnLine("h", across);
    await Promise.resolve();
    expect(updates).toBe(1);
    stop();
  });

  it("draws a line's hops over the others, and nothing for a line that hops over none", async () => {
    useDrawnLines.setState({ lines: {} });
    setDrawnLine("h", across);
    setDrawnLine("v", down);
    await Promise.resolve();
    const { lines } = useDrawnLines.getState();
    expect(hoppedLine(lines, "h", 5)).toContain("A 5,5 0 0 1 85,50");
    expect(hoppedLine(lines, "v", 5)).toBe("");
    expect(hoppedLine(lines, "gone", 5)).toBe("");
    setDrawnLine("v", null);
    await Promise.resolve();
    expect(hoppedLine(useDrawnLines.getState().lines, "h", 5)).toBe("");
  });
});

describe("where a run's handle goes", () => {
  const run = { from: { x: 100, y: 0 }, to: { x: 100, y: 200 } };

  it("goes in the middle of the run when the caption isn't there", () => {
    expect(clearOfCaption(run.from, run.to, null)).toEqual({ x: 100, y: 100 });
    expect(clearOfCaption(run.from, run.to, { x: 300, y: 100, halfWidth: 40, halfHeight: 20 })).toEqual({ x: 100, y: 100 });
  });

  it("moves along the run to just clear of a caption on it", () => {
    expect(clearOfCaption(run.from, run.to, { x: 100, y: 100, halfWidth: 60, halfHeight: 22 })).toEqual({ x: 100, y: 78 });
  });

  it("falls back to a quarter of the way along when the caption is longer than the run", () => {
    const short = { from: { x: 0, y: 0 }, to: { x: 40, y: 0 } };
    expect(clearOfCaption(short.from, short.to, { x: 20, y: 0, halfWidth: 60, halfHeight: 22 })).toEqual({ x: 10, y: 0 });
  });
});
