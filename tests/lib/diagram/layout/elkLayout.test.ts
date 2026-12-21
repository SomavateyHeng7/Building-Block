import { describe, expect, it } from "vitest";
import { elkLayout } from "@/lib/diagram/layout/elkLayout";
import { absolutePosition } from "@/lib/diagram/layout/layout";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import type { DiagramEdge, DiagramNode } from "@/lib/diagram/types";

const block = (id: string, parentId?: string): DiagramNode => ({
  id,
  type: "block",
  position: { x: 0, y: 0 },
  size: { width: 140, height: 56 },
  ...(parentId ? { parentId } : {}),
  data: { kind: "block", label: id, containerId: parentId ?? null },
});
const container = (id: string): DiagramNode => ({ id, type: "container", position: { x: 0, y: 0 }, size: { width: 100, height: 100 }, data: { kind: "container", label: id } });
const edge = (id: string, source: string, target: string, extra: Partial<DiagramEdge> = {}): DiagramEdge => ({ id, source, target, bend: { x: 5, y: 5 }, runs: [10], ...extra });

const nodes = [container("front"), container("back"), block("web", "front"), block("admin", "front"), block("api", "back"), block("worker", "back"), block("db"), block("queue")];
const edges = [edge("1", "web", "api"), edge("2", "admin", "api"), edge("3", "api", "db"), edge("4", "api", "queue"), edge("5", "queue", "worker"), edge("6", "worker", "web", { style: "dashed" })];

const box = (node: DiagramNode, all: DiagramNode[]) => ({ ...absolutePosition(node, all), ...node.size });
const overlap = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe("thorough layout (ELK)", () => {
  it("places every box without overlaps, keeps components inside their containers, and follows the flow", async () => {
    const laid = await elkLayout(nodes, edges, { direction: "LR" });
    const blocks = laid.nodes.filter((node) => node.type === "block");
    for (const [i, a] of blocks.entries()) for (const b of blocks.slice(i + 1)) expect(overlap(box(a, laid.nodes), box(b, laid.nodes)), `${a.id} / ${b.id}`).toBe(false);
    for (const node of blocks.filter((candidate) => candidate.parentId)) {
      const inner = box(node, laid.nodes);
      const outer = box(laid.nodes.find((candidate) => candidate.id === node.parentId)!, laid.nodes);
      expect(inner.x).toBeGreaterThanOrEqual(outer.x);
      expect(inner.y).toBeGreaterThan(outer.y);
      expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
      expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
    }
    const x = (id: string) => box(laid.nodes.find((node) => node.id === id)!, laid.nodes).x;
    expect(x("web")).toBeLessThan(x("api"));
    expect(x("api")).toBeLessThan(x("db"));
    // Sizes of components are kept; bends are cleared and sides chosen.
    expect(blocks.every((node) => node.size.width === 140 && node.size.height === 56)).toBe(true);
    expect(laid.edges.every((item) => !item.bend && !item.runs && item.sourceSide && item.targetSide)).toBe(true);
  });

  it("goes top to bottom when asked, and is put in place as one undo step only if the view hasn't changed", async () => {
    const laid = await elkLayout(nodes, edges, { direction: "TB" });
    const y = (id: string) => box(laid.nodes.find((node) => node.id === id)!, laid.nodes).y;
    expect(y("web")).toBeLessThan(y("db"));

    const diagram = createBlankDiagram();
    diagram.sections[0] = { ...diagram.sections[0], nodes, edges };
    useDiagramStore.getState().loadDiagram(diagram);
    const from = getActiveSection(useDiagramStore.getState().diagram).nodes;
    expect(useDiagramStore.getState().applyLayout(laid, [...from])).toBe(false);
    expect(useDiagramStore.getState().applyLayout(laid, from)).toBe(true);
    expect(getActiveSection(useDiagramStore.getState().diagram).nodes.find((node) => node.id === "db")?.position).toEqual(laid.nodes.find((node) => node.id === "db")?.position);
    useDiagramStore.getState().undo();
    expect(getActiveSection(useDiagramStore.getState().diagram).nodes).toEqual(nodes);
  });
});
