import { describe, expect, it } from "vitest";
import { EDGE_REACH, findGlue, POINT_REACH, pointOnSide } from "@/lib/diagram/layout/glue";

// A 200 × 100 box at (100, 100): its right side runs from (300, 100) to (300, 200), its dot at (300, 150).
const box = { id: "a", x: 100, y: 100, width: 200, height: 100 };

describe("findGlue", () => {
  it("catches nothing on empty canvas, so the end just follows the pointer", () => {
    expect(findGlue({ x: 500, y: 500 }, [box])).toBeNull();
    // Outside the edge's reach, even right beside the box.
    expect(findGlue({ x: 300 + EDGE_REACH + 2, y: 120 }, [box])).toBeNull();
  });

  it("glues to a dot only close up, never from across the box", () => {
    expect(findGlue({ x: 300 + POINT_REACH - 1, y: 150 }, [box])).toMatchObject({ kind: "point", side: "right", at: { x: 300, y: 150 } });
    // 30 px from the dot used to catch it (36 px radius); now it's the box itself.
    expect(findGlue({ x: 270, y: 150 }, [box])?.kind).toBe("shape");
  });

  it("on an edge, follows the pointer along it instead of jumping in eighths", () => {
    const glue = findGlue({ x: 300, y: 131 }, [box]);
    expect(glue).toMatchObject({ kind: "side", side: "right", at: { x: 300, y: 131 } });
    expect(glue?.along).toBeCloseTo(0.31, 5);
  });

  it("settles on an eighth only within a few pixels of it, to line lines up", () => {
    // 0.25 of the side is y = 125; 3 px off is pulled onto it, 9 px off isn't.
    expect(findGlue({ x: 301, y: 128 }, [box])).toMatchObject({ kind: "side", along: 0.25, at: { x: 300, y: 125 } });
    expect(findGlue({ x: 301, y: 134 }, [box])?.along).not.toBe(0.25);
  });

  it("keeps off the corners", () => {
    const glue = findGlue({ x: 300, y: 101 }, [box]);
    expect(glue?.along).toBeGreaterThanOrEqual(0.04);
  });

  it("inside a box is shape glue on the innermost box: a component in a container wins", () => {
    const container = { id: "c", x: 0, y: 0, width: 600, height: 400 };
    expect(findGlue({ x: 200, y: 150 }, [container, box])).toMatchObject({ kind: "shape", nodeId: "a", side: null });
    expect(findGlue({ x: 500, y: 350 }, [container, box])).toMatchObject({ kind: "shape", nodeId: "c" });
  });

  it("feels the same at any zoom: reaches are screen pixels", () => {
    // Zoomed out to a half, 20 canvas px is 10 on screen: within the dot's reach.
    expect(findGlue({ x: 320, y: 150 }, [box], 0.5)?.kind).toBe("point");
    expect(findGlue({ x: 320, y: 150 }, [box], 1)).toBeNull();
  });

  it("puts points on each side where expected", () => {
    expect(pointOnSide(box, "top", 0.25)).toEqual({ x: 150, y: 100 });
    expect(pointOnSide(box, "bottom")).toEqual({ x: 200, y: 200 });
    expect(pointOnSide(box, "left", 1)).toEqual({ x: 100, y: 200 });
  });
});
