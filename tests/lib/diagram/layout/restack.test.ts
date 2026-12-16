import { describe, expect, it } from "vitest";
import { restackNodes } from "@/lib/diagram/layout/layout";
import type { DiagramNode } from "@/lib/diagram/types";

function block(id: string, zIndex?: number, parentId?: string): DiagramNode {
  return {
    id,
    type: "block",
    position: { x: 0, y: 0 },
    size: { width: 100, height: 40 },
    parentId,
    zIndex,
    data: { kind: "block", label: id, containerId: parentId ?? null },
  };
}

function container(id: string, zIndex?: number): DiagramNode {
  return { id, type: "container", position: { x: 0, y: 0 }, size: { width: 300, height: 200 }, zIndex, data: { kind: "container", label: id } };
}

const z = (nodes: DiagramNode[], id: string) => nodes.find((node) => node.id === id)!.zIndex ?? 0;

describe("restackNodes", () => {
  it("brings boxes above every other box, keeping their order among themselves", () => {
    const nodes = [block("a"), block("b", 3), block("c"), block("d", 1)];
    const next = restackNodes(nodes, ["c", "a"], "front");
    expect(z(next, "a")).toBe(4);
    expect(z(next, "c")).toBe(5); // drawn after a when both were 0, so it stays above it
    expect(z(next, "b")).toBe(3);
  });

  it("brings a component in a container above other boxes on the canvas", () => {
    const nodes = [container("box"), block("inside", undefined, "box"), block("loose", 2)];
    const next = restackNodes(nodes, ["inside"], "front");
    expect(z(next, "inside")).toBeGreaterThan(z(next, "loose"));
  });

  it("sends boxes behind the others beside them, in their own container", () => {
    const nodes = [container("box"), block("x", undefined, "box"), block("y", 2, "box"), block("loose", -5)];
    const next = restackNodes(nodes, ["y"], "back");
    expect(z(next, "y")).toBe(-1);
    // Boxes elsewhere don't count: the loose one at -5 isn't in the container.
    expect(z(next, "loose")).toBe(-5);
  });

  it("sends a box back on the canvas", () => {
    const nodes = [container("box"), block("a")];
    const next = restackNodes(nodes, ["a"], "back");
    expect(z(next, "a")).toBeLessThan(z(next, "box"));
  });

  it("returns the same nodes when they're already in front or behind, so no undo step is made", () => {
    const nodes = [block("a"), block("b", 5)];
    expect(restackNodes(nodes, ["b"], "front")).toBe(nodes);
    const behind = [block("a", -2), block("b")];
    expect(restackNodes(behind, ["a"], "back")).toBe(behind);
    expect(restackNodes(nodes, ["missing"], "front")).toBe(nodes);
  });
});
