import { describe, expect, it } from "vitest";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { linkedPlaces, otherPlaces, syncLinkedComponents } from "@/lib/diagram/features/linkedViews";
import { parseDiagram } from "@/lib/diagram/validate";
import type { Diagram, DiagramNode } from "@/lib/diagram/types";

const block = (id: string, label: string, x = 0, extra: Record<string, unknown> = {}): DiagramNode => ({
  id,
  type: "block",
  position: { x, y: 0 },
  size: { width: 140, height: 56 },
  data: { kind: "block", label, containerId: null, ...extra },
}) as DiagramNode;

function setup(): Diagram {
  const diagram = createBlankDiagram();
  diagram.sections = [
    { id: "overview", name: "Overview", nodes: [block("web", "Web"), block("api", "Orders API", 300)], edges: [{ id: "e", source: "web", target: "api" }] },
    { id: "payments", name: "Payments", nodes: [block("pay", "Payments", 0)], edges: [] },
    { id: "seq", name: "Flow", kind: "sequence", nodes: [], sequence: { participants: [], steps: [] } },
  ];
  diagram.activeSectionId = "overview";
  useDiagramStore.getState().loadDiagram(diagram);
  return diagram;
}
const store = () => useDiagramStore.getState();
const tab = (id: string) => store().diagram.sections.find((section) => section.id === id)!;
const named = (id: string, label: string) => tab(id).nodes.find((node) => node.data.label === label)!;

describe("one component in many views", () => {
  it("shows components on another tab as linked copies, beside what's there, with the connections between them", () => {
    setup();
    expect(store().showOnTab(["web", "api"], "payments")).toEqual({ added: 2, already: 0 });
    const copy = named("payments", "Orders API");
    const web = named("overview", "Web");
    expect(copy.data.kind === "block" && copy.data.ref).toBeTruthy();
    expect(copy.data.kind === "block" && copy.data.ref).toBe(named("overview", "Orders API").data.kind === "block" && (named("overview", "Orders API").data as { ref: string }).ref);
    expect(copy.position.x).toBeGreaterThanOrEqual(140 + 80);
    expect(tab("payments").edges).toHaveLength(1);
    expect(otherPlaces(store().diagram, web).map((place) => place.where)).toEqual(["Payments"]);
    // Already there: nothing more is added; a sequence tab can't show components.
    expect(store().showOnTab(["web"], "payments")).toEqual({ added: 0, already: 1 });
    expect(store().showOnTab(["web"], "seq")).toEqual({ added: 0, already: 0 });
  });

  it("keeps the name, category and details the same everywhere, but not the place, size or look", () => {
    setup();
    store().showOnTab(["api"], "payments");
    const copy = named("payments", "Orders API");
    store().setActiveSection("payments");
    store().updateNodeLabel(copy.id, "Orders service");
    store().updateNodeDetails(copy.id, { owner: "Team Shop" });
    store().setNodeGeometry(copy.id, { x: 900, y: 40, width: 200, height: 80 });
    const original = tab("overview").nodes.find((node) => node.id === "api")!;
    expect(original.data).toMatchObject({ label: "Orders service", owner: "Team Shop" });
    expect(original.position).toEqual({ x: 300, y: 0 });
    expect(original.size).toEqual({ width: 140, height: 56 });
    // One undo step puts both back.
    store().undo();
    store().undo();
    store().undo();
    expect(tab("overview").nodes.find((node) => node.id === "api")!.data.label).toBe("Orders API");
    expect(named("payments", "Orders API")).toBeTruthy();
  });

  it("follows into internal designs, and a copy made by duplicating or pasting stands on its own", () => {
    setup();
    store().openDetail("web");
    store().addBlock({ x: 0, y: 0 });
    const inner = store().selectedNodeIds[0];
    store().updateNodeLabel(inner, "Router");
    store().showOnTab([inner], "payments");
    store().closeDetail();
    store().setActiveSection("payments");
    const router = named("payments", "Router");
    store().updateNodeLabel(router.id, "Edge router");
    const web = tab("overview").nodes.find((node) => node.id === "web")!;
    expect(web.data.kind === "block" && web.data.detail?.nodes[0].data.label).toBe("Edge router");

    store().setSelection([router.id]);
    store().duplicateSelection();
    const duplicate = getActiveSection(store().diagram).nodes.find((node) => node.id === store().selectedNodeIds[0])!;
    expect(duplicate.data.kind === "block" && duplicate.data.ref).toBeFalsy();
    store().updateNodeLabel(duplicate.id, "Something else");
    expect(named("payments", "Edge router")).toBeTruthy();
    store().duplicateSection("payments");
    const copyTab = store().diagram.sections.find((section) => section.name === "Payments copy")!;
    expect(copyTab.nodes.some((node) => node.data.kind === "block" && node.data.ref)).toBe(false);
  });

  it("unlinks a copy, and takes the link off the last one left", () => {
    setup();
    store().showOnTab(["api"], "payments");
    store().setActiveSection("payments");
    store().unlinkNodes([named("payments", "Orders API").id]);
    expect(linkedPlaces(store().diagram).size).toBe(0);
    const original = tab("overview").nodes.find((node) => node.id === "api")!;
    expect(original.data.kind === "block" && original.data.ref).toBeFalsy();
  });

  it("keeps the link in the file, and syncs only what an edit changed", () => {
    const diagram = setup();
    const linked = { ...diagram, sections: diagram.sections.map((section) => (section.id === "payments" ? { ...section, nodes: [...section.nodes, block("api2", "Orders API", 0, { ref: "ref_1" })] } : section.id === "overview" ? { ...section, nodes: section.nodes.map((node) => (node.id === "api" ? block("api", "Orders API", 300, { ref: "ref_1" }) : node)) } : section)) };
    const { diagram: read } = parseDiagram(JSON.parse(JSON.stringify({ ...linked, sections: [...linked.sections, { id: "x", name: "X", nodes: [block("bad", "Bad", 0, { ref: "no spaces allowed" })] }] })));
    expect(linkedPlaces(read).get("ref_1")).toHaveLength(2);
    expect(read.sections.find((section) => section.id === "x")!.nodes[0].data).not.toHaveProperty("ref");
    // Two copies changed the same way (Replace on every tab) agree: nothing to copy over.
    const both = { ...read, sections: read.sections.map((section) => ({ ...section, nodes: section.nodes.map((node) => (node.data.kind === "block" && node.data.ref ? ({ ...node, data: { ...node.data, label: "Orders" } } as DiagramNode) : node)) })) };
    expect(syncLinkedComponents(read, both)).toBe(both);
  });
});
