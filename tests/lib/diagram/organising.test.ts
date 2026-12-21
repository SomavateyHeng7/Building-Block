import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { parseDiagram } from "@/lib/diagram/validate";
import { hiddenIds, isLocked, lockedIds } from "@/lib/diagram/features/layers";
import { fieldNameTaken, fillFromCsv, parseCsv } from "@/lib/diagram/features/fields";
import { suggestNodeAlt, suggestTabAlt } from "@/lib/diagram/features/altText";
import { freeSpot, snapToGrid, snapToGuides } from "@/lib/diagram/layout/guides";
import { fromFlowNodes, toFlowEdges, toFlowNodes } from "@/lib/diagram/layout/flowAdapter";
import { componentRows } from "@/lib/diagram/export/export";
import { solutionDocument } from "@/lib/diagram/export/exportDocument";
import { mergeImportExtras } from "@/lib/diagram/import/mergeImport";
import { rulerStep } from "@/components/editor/canvas/Rulers";
import { searchDiagram } from "@/lib/diagram/features/search";
import type { Diagram, DiagramNode } from "@/lib/diagram/types";

const store = () => useDiagramStore.getState();
const view = () => getActiveSection(store().diagram);
const nodeOf = (id: string) => view().nodes.find((node) => node.id === id)!;

beforeEach(() => {
  vi.stubGlobal("window", {});
  store().loadDiagram(createBlankDiagram());
});

function addBlock(x: number, y = 0, name?: string) {
  store().addBlock({ x, y });
  const id = store().selectedNodeIds[0];
  if (name) store().updateNodeLabel(id, name);
  return id;
}

const roundTrip = (diagram: Diagram) => parseDiagram(JSON.parse(JSON.stringify(diagram))).diagram;

describe("locking shapes (Visio's Protection)", () => {
  it("keeps a locked shape from being deleted, turned, resized from the panel, nudged in a layout or moved by Tidy", () => {
    const a = addBlock(0);
    const b = addBlock(300);
    store().setLocked([a], true);
    expect(nodeOf(a).locked).toBe(true);
    store().deleteNodes([a, b]);
    expect(view().nodes.map((node) => node.id)).toEqual([a]);
    store().rotateNodes([a], 90);
    store().setNodeGeometry(a, { width: 400 });
    expect(nodeOf(a).size).toEqual({ width: 140, height: 56 });
    const c = addBlock(600, 200);
    store().setSelection([a, c]);
    store().arrangeSelection("align-top");
    expect(nodeOf(a).position).toEqual({ x: 0, y: 0 });
    expect(nodeOf(c).position.y).toBe(0);
    store().tidyDiagram("TB");
    expect(nodeOf(a).position).toEqual({ x: 0, y: 0 });
    // Unlocked, it can go; locking was one undo step.
    store().setLocked([a], false);
    expect(nodeOf(a).locked).toBeUndefined();
  });

  it("is drawn without resize handles or drag, and survives a drag of the canvas and a save", () => {
    const a = addBlock(0);
    store().setLocked([a], true);
    const [flow] = toFlowNodes(view().nodes, new Set());
    expect(flow).toMatchObject({ draggable: false, deletable: false, className: "bb-locked nopan" });
    expect(flow.ariaLabel).toContain("locked");
    // React Flow's nodes don't carry the lock; turned back into the diagram's, they keep it.
    const moved = fromFlowNodes([{ ...flow, position: { x: 5, y: 5 } }], view().nodes);
    expect(moved[0].locked).toBe(true);
    expect(roundTrip(store().diagram).sections[0].nodes[0].locked).toBe(true);
  });
});

describe("layers", () => {
  it("hide what's on them (and in a hidden container) from the canvas and from Select all, and lock it together", () => {
    const container = (() => {
      store().addContainer({ x: 0, y: 0 });
      return store().selectedNodeIds[0];
    })();
    store().addBlock({ x: 20, y: 50 }, container);
    const inside = store().selectedNodeIds[0];
    const outside = addBlock(600);
    const network = store().addLayer("Network")!;
    store().setNodesLayer([container], network);
    expect(nodeOf(container).layer).toBe(network);
    store().setSelection([container]);
    store().updateLayer(network, { hidden: true });
    // Hiding the layer takes what it hides out of the selection.
    expect(store().selectedNodeIds).toEqual([]);
    expect([...hiddenIds(view().nodes, store().diagram.layers)].sort()).toEqual([container, inside].sort());
    store().selectAll();
    expect(store().selectedNodeIds).toEqual([outside]);
    const flows = toFlowNodes(view().nodes, new Set(), null, store().diagram.layers);
    expect(flows.filter((flow) => flow.hidden).map((flow) => flow.id).sort()).toEqual([container, inside].sort());
    store().updateLayer(network, { hidden: false, locked: true });
    expect(isLocked(nodeOf(container), store().diagram.layers)).toBe(true);
    expect(lockedIds(view().nodes, store().diagram.layers).has(inside)).toBe(false);
  });

  it("hide the connections of hidden shapes", () => {
    const a = addBlock(0);
    const b = addBlock(400);
    store().addConnection({ source: a, target: b });
    const [edge] = toFlowEdges(view().edges!, null, false, null, false, undefined, new Set([a]));
    expect(edge.hidden).toBe(true);
  });

  it("are named, renamed and removed; removing one leaves its shapes on no layer", () => {
    const a = addBlock(0);
    const first = store().addLayer()!;
    expect(store().diagram.layers![0].name).toBe("Layer 1");
    store().updateLayer(first, { name: "Security" });
    store().setNodesLayer([a], first);
    const saved = roundTrip(store().diagram);
    expect(saved.layers).toEqual([{ id: first, name: "Security" }]);
    expect(saved.sections[0].nodes[0].layer).toBe(first);
    store().removeLayer(first);
    expect(store().diagram.layers).toBeUndefined();
    expect(nodeOf(a).layer).toBeUndefined();
  });

  it("drop a shape's layer when the file doesn't have it", () => {
    const a = addBlock(0);
    const diagram = store().diagram;
    const broken = { ...diagram, sections: [{ ...diagram.sections[0], nodes: [{ ...nodeOf(a), layer: "nowhere" }] }] };
    expect(roundTrip(broken).sections[0].nodes[0].layer).toBeUndefined();
  });
});

describe("the diagram's own fields (Shape Data)", () => {
  it("are added, set on several shapes at once, renamed and removed with their values", () => {
    const a = addBlock(0);
    const b = addBlock(300);
    expect(store().addField(" Cost ")).toBe(true);
    // Taken: the same name in any case, or a detail every component has.
    expect(store().addField("cost")).toBe(false);
    expect(store().addField("Owner")).toBe(false);
    store().setNodeField([a, b], "Cost", "120");
    expect(nodeOf(b).data.fields).toEqual({ Cost: "120" });
    expect(store().renameField("Cost", "Monthly cost")).toBe(true);
    expect(nodeOf(a).data.fields).toEqual({ "Monthly cost": "120" });
    expect(roundTrip(store().diagram).sections[0].nodes[0].data.fields).toEqual({ "Monthly cost": "120" });
    store().setNodeField([a], "Monthly cost", "  ");
    expect(nodeOf(a).data.fields).toBeUndefined();
    store().removeField("Monthly cost");
    expect(store().diagram.fields).toBeUndefined();
    expect(nodeOf(b).data.fields).toBeUndefined();
  });

  it("reads CSV as spreadsheets write it", () => {
    expect(parseCsv('﻿Name,Note\r\n"Orders, v2","Says ""hi""\nthere"\r\n\r\nWeb,\'=1+1')).toEqual([
      ["Name", "Note"],
      ["Orders, v2", 'Says "hi"\nthere'],
      ["Web", "=1+1"],
    ]);
    expect(parseCsv("Name;Cost\nWeb;3")).toEqual([
      ["Name", "Cost"],
      ["Web", "3"],
    ]);
  });

  it("fill from CSV by name, in one undo step: known columns fill details, others become fields", () => {
    const web = addBlock(0, 0, "Web shop");
    addBlock(300, 0, "Orders");
    const result = store().fillFieldsFromCsv("Component,Owner,Cost,Link\nweb  SHOP,Storefront team,40,https://wiki/x\nGhost,Nobody,1,\nOrders,,,javascript:alert(1)");
    // Orders matched, but its only value (a link that isn't a web address) was left out.
    expect(result).toMatchObject({ updated: 1, unmatched: ["Ghost"], addedFields: ["Cost"] });
    expect(nodeOf(web).data).toMatchObject({ owner: "Storefront team", link: "https://wiki/x", fields: { Cost: "40" } });
    store().undo();
    expect(nodeOf(web).data.owner).toBeUndefined();
    expect(store().diagram.fields).toBeUndefined();
  });

  it("read back the component list the editor exports, matching each row's tab", () => {
    const web = addBlock(0, 0, "Web");
    store().addField("Cost");
    store().setNodeField([web], "Cost", "10");
    const rows = componentRows(store().diagram);
    expect(rows[0].slice(-2)).toEqual(["Alt text", "Cost"]);
    const edited = rows.map((row, index) => (index === 1 ? [...row.slice(0, -1), "25"] : row));
    const csv = edited.map((row) => row.map((value) => `"${value}"`).join(",")).join("\n");
    expect(fillFromCsv(store().diagram, csv).diagram.sections[0].nodes[0].data.fields).toEqual({ Cost: "25" });
    const otherTab = edited.map((row, index) => (index === 1 ? ["Elsewhere", ...row.slice(1)] : row));
    expect(fillFromCsv(store().diagram, otherTab.map((row) => row.join(",")).join("\n")).updated).toBe(0);
  });

  it("say why a CSV can't be used", () => {
    expect(fillFromCsv(store().diagram, "Name").problem).toMatch(/heading row/);
    expect(fillFromCsv(store().diagram, "Name,Section\nWeb,Tab").problem).toMatch(/nothing to fill/);
    expect(fieldNameTaken("technology", [])).toBe(true);
  });

  it("go into the solution document and search", () => {
    const web = addBlock(0, 0, "Web");
    store().addField("SLA");
    store().setNodeField([web], "SLA", "99.95%");
    expect(solutionDocument(store().diagram)).toContain("| SLA |");
    expect(searchDiagram(store().diagram, "99.95").map((result) => result.id)).toContain(web);
  });
});

describe("alt text", () => {
  it("is written from the diagram as a start, kept on shapes and tabs, and read out on the canvas", () => {
    const web = addBlock(0, 0, "Web");
    const api = addBlock(300, 0, "API");
    store().addConnection({ source: web, target: api });
    store().updateConnection(view().edges![0].id, { label: "Orders", protocol: "REST" });
    expect(suggestNodeAlt(nodeOf(web), view().nodes, view().edges!)).toBe("Web. Web sends Orders to API over REST.");
    expect(suggestTabAlt(view())).toBe(`${view().name}: an architecture diagram with 2 components. Components: Web and API. Web sends Orders to API over REST.`);
    store().updateNodeDetails(web, { alt: "The shop's website" });
    store().setSectionAlt("Checkout, end to end");
    const saved = roundTrip(store().diagram);
    expect(saved.sections[0].alt).toBe("Checkout, end to end");
    expect(saved.sections[0].nodes.find((node) => node.id === web)!.data.alt).toBe("The shop's website");
    expect(toFlowNodes(view().nodes, new Set()).find((node) => node.id === web)!.ariaLabel).toBe("Web, component. The shop's website");
    expect(solutionDocument(store().diagram)).toContain("Checkout, end to end");
  });
});

describe("ruler guides, the grid and where tapped items go", () => {
  it("guides are kept per canvas, sorted and whole, and boxes snap to the nearest one", () => {
    store().setGuides({ x: [200.4, 100, 100], y: [50] });
    expect(view().guides).toEqual({ x: [100, 200], y: [50] });
    expect(roundTrip(store().diagram).sections[0].guides).toEqual({ x: [100, 200], y: [50] });
    store().setGuides({});
    expect(view().guides).toBeUndefined();
    expect(snapToGuides({ x: 95, y: 0, width: 50, height: 20 }, { x: [100] }, 6)).toEqual({ dx: 5, dy: null });
    // The box's middle (x 120) is nearer the guide at 122 than its left edge is.
    expect(snapToGuides({ x: 95, y: 0, width: 50, height: 20 }, { x: [122] }, 6).dx).toBe(2);
    expect(snapToGrid({ x: 21, y: 9 }, 16)).toEqual({ dx: -5, dy: 7 });
  });

  it("ruler numbers are 1, 2 or 5 a power of ten apart, about 60 screen pixels", () => {
    expect(rulerStep(1)).toEqual({ major: 100, minor: 20 });
    expect(rulerStep(2).major).toBe(50);
    expect(rulerStep(0.25).major).toBe(500);
  });

  it("a tapped item goes in the nearest clear spot", () => {
    expect(freeSpot({ x: 0, y: 0 }, { width: 100, height: 50 }, [])).toEqual({ x: 0, y: 0 });
    const spot = freeSpot({ x: 0, y: 0 }, { width: 100, height: 50 }, [{ x: 0, y: 0, width: 100, height: 50 }]);
    expect(spot).not.toEqual({ x: 0, y: 0 });
    const clear = spot.y >= 66 || spot.y <= -66 || spot.x >= 116 || spot.x <= -116;
    expect(clear).toBe(true);
  });
});

describe("tidying a selection", () => {
  it("lays out only the selected boxes, from where they were, in one undo step", () => {
    const a = addBlock(500, 500);
    const b = addBlock(520, 900);
    const c = addBlock(0, 0);
    store().addConnection({ source: a, target: b });
    store().setSelection([a, b]);
    expect(store().tidySelection("LR")).toBe(true);
    // The pair now runs left to right, starting where the selection's top-left was.
    expect(nodeOf(a).position.y).toBe(nodeOf(b).position.y);
    expect(nodeOf(b).position.x).toBeGreaterThan(nodeOf(a).position.x);
    expect(Math.min(nodeOf(a).position.x, nodeOf(b).position.x)).toBe(500);
    expect(nodeOf(c).position).toEqual({ x: 0, y: 0 });
    store().undo();
    expect(nodeOf(b).position).toEqual({ x: 520, y: 900 });
  });

  it("refuses boxes in different containers, or just one", () => {
    store().addContainer({ x: 0, y: 0 });
    const container = store().selectedNodeIds[0];
    store().addBlock({ x: 20, y: 50 }, container);
    const inside = store().selectedNodeIds[0];
    const outside = addBlock(800);
    store().setSelection([inside, outside]);
    expect(store().tidySelection("LR")).toBe(false);
    store().setSelection([outside]);
    expect(store().tidySelection("LR")).toBe(false);
  });
});

describe("importing layers and fields into an open diagram", () => {
  it("joins them to ones of the same name", () => {
    const node = { id: "n", type: "block", position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, layer: "imported", data: { kind: "block", label: "A", containerId: null, fields: { cost: "3" } } } as DiagramNode;
    const merged = mergeImportExtras(
      { layers: [{ id: "mine", name: "Network" }], fields: ["Cost"] },
      { sections: [{ id: "s", name: "S", nodes: [node] }], layers: [{ id: "imported", name: "network" }, { id: "new", name: "Data" }], fields: ["cost", "SLA"] },
    );
    expect(merged.layers!.map((layer) => layer.name)).toEqual(["Network", "Data"]);
    expect(merged.fields).toEqual(["Cost", "SLA"]);
    expect(merged.sections[0].nodes[0]).toMatchObject({ layer: "mine", data: { fields: { Cost: "3" } } });
  });
});
