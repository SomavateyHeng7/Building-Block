import { describe, expect, it } from "vitest";
import type { NodePositionChange } from "@xyflow/react";
import { snapDrag } from "@/components/editor/canvas/Canvas";
import type { DiagramNode } from "@/lib/diagram/types";

const block = (id: string, x: number, y: number): DiagramNode => ({
  id,
  type: "block",
  position: { x, y },
  size: { width: 96, height: 96 },
  data: { kind: "block", label: id, containerId: null },
});
const drag = (id: string, x: number, y: number): NodePositionChange => ({ id, type: "position", position: { x, y }, dragging: true });

describe("snapping a dragged box", () => {
  it("lands on a ruler guide near enough, before another box farther off", () => {
    const changes = [drag("a", 100, 78)];
    snapDrag(changes, [block("a", 0, 0), block("b", 500, 500)], 1.25, false, { guides: { x: [96] } });
    expect(changes[0].position).toEqual({ x: 96, y: 78 });
  });

  it("goes to the grid where no box or guide is close, and not with Alt", () => {
    const changes = [drag("a", 21, 9)];
    snapDrag(changes, [block("a", 0, 0)], 1, false, { grid: 16 });
    expect(changes[0].position).toEqual({ x: 16, y: 16 });
    const free = [drag("a", 21, 9)];
    snapDrag(free, [block("a", 0, 0)], 1, true, { grid: 16, guides: { x: [20] } });
    expect(free[0].position).toEqual({ x: 21, y: 9 });
  });

  it("doesn't snap to a box hidden by its layer", () => {
    const changes = [drag("a", 503, 0)];
    snapDrag(changes, [block("a", 0, 0), block("b", 500, 300)], 1, false, { hidden: new Set(["b"]) });
    expect(changes[0].position).toEqual({ x: 503, y: 0 });
  });
});
