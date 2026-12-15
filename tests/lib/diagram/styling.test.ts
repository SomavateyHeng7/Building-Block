import { beforeEach, describe, expect, it, vi } from "vitest";
import { MarkerType } from "@xyflow/react";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { parseDiagram } from "@/lib/diagram/validate";
import { LINE_WEIGHTS, toFlowEdges } from "@/lib/diagram/layout/flowAdapter";
import { parseDrawio } from "@/lib/diagram/import/importDrawio";
import { iconLabel, iconNameFromFile, parseCustomIcons } from "@/lib/diagram/features/customIcons";
import { searchDiagram } from "@/lib/diagram/features/search";
import { pdfPageLayout } from "@/lib/diagram/export/export";
import type { DiagramEdge } from "@/lib/diagram/types";

const store = () => useDiagramStore.getState();
const view = () => getActiveSection(store().diagram);
/** A 1×1 PNG, as an uploaded icon is kept. */
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

beforeEach(() => {
  vi.stubGlobal("window", {});
  store().loadDiagram(createBlankDiagram());
});

function twoConnected() {
  store().addBlock({ x: 0, y: 0 });
  const a = store().selectedNodeIds[0];
  store().addBlock({ x: 300, y: 0 });
  const b = store().selectedNodeIds[0];
  store().addBlock({ x: 600, y: 0 });
  const c = store().selectedNodeIds[0];
  const ab = store().addConnection({ source: a, target: b })!;
  const bc = store().addConnection({ source: b, target: c })!;
  return { a, b, c, ab, bc };
}

const roundTrip = () => parseDiagram(JSON.parse(JSON.stringify(store().diagram)));

describe("line colour, thickness and arrowheads", () => {
  it("draws a line in its colour and weight, with open or filled arrowheads", () => {
    const edge: DiagramEdge = { id: "e", source: "a", target: "b", color: "#dc2626", weight: "heavy", arrowhead: "open", style: "dashed" };
    const [flow] = toFlowEdges([edge], null, false);
    expect(flow.style).toMatchObject({ stroke: "#dc2626", strokeWidth: LINE_WEIGHTS.heavy, strokeDasharray: "18 14" });
    expect(flow.markerEnd).toMatchObject({ type: MarkerType.Arrow, color: "#dc2626" });
    const [plain] = toFlowEdges([{ id: "p", source: "a", target: "b" }], null, false);
    expect(plain.style).toMatchObject({ stroke: "#52525b", strokeWidth: LINE_WEIGHTS.normal, strokeDasharray: undefined });
    expect(plain.markerEnd).toMatchObject({ type: MarkerType.ArrowClosed });
  });

  it("keeps the arrowhead's size about the same on a thicker line", () => {
    const size = (weight?: DiagramEdge["weight"]) =>
      (toFlowEdges([{ id: "e", source: "a", target: "b", weight }], null, false)[0].markerEnd as { width: number }).width;
    // Markers are measured in line widths: the on-screen size is width × line width.
    expect(size("heavy") * LINE_WEIGHTS.heavy).toBeLessThan(size() * LINE_WEIGHTS.normal * 2);
    expect(size("heavy") * LINE_WEIGHTS.heavy).toBeGreaterThan(size() * LINE_WEIGHTS.normal);
  });

  it("restyles every selected line in one undo step, and saves and reads it back", () => {
    const { ab, bc } = twoConnected();
    store().updateConnections([ab, bc], { color: "#2563eb", weight: "thick", arrowhead: "open" });
    expect(view().edges?.every((edge) => edge.color === "#2563eb" && edge.weight === "thick")).toBe(true);

    const { diagram, fixes } = roundTrip();
    expect(fixes).toEqual([]);
    expect(diagram.sections[0].edges?.[0]).toMatchObject({ color: "#2563eb", weight: "thick", arrowhead: "open" });

    store().undo();
    expect(view().edges?.some((edge) => edge.color)).toBe(false);
  });

  it("drops a colour, weight or arrowhead it can't read", () => {
    const { ab } = twoConnected();
    const raw = JSON.parse(JSON.stringify(store().diagram));
    Object.assign(raw.sections[0].edges.find((edge: DiagramEdge) => edge.id === ab), { color: "red; x", weight: "huge", arrowhead: "diamond" });
    const edge = parseDiagram(raw).diagram.sections[0].edges!.find((candidate) => candidate.id === ab)!;
    expect(edge.color).toBeUndefined();
    expect(edge.weight).toBeUndefined();
    expect(edge.arrowhead).toBeUndefined();
  });

  it("takes a draw.io line's colour, thickness and open arrow, but not plain black", async () => {
    const box = (id: string, x: number) => `<mxCell id="${id}" value="${id}" vertex="1" parent="1"><mxGeometry x="${x}" y="0" width="100" height="40" as="geometry"/></mxCell>`;
    const line = (id: string, style: string) => `<mxCell id="${id}" style="${style}" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>`;
    const { sections } = await parseDrawio(
      `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${box("a", 0)}${box("b", 300)}${line("e1", "strokeColor=#B85450;strokeWidth=3;endArrow=open;")}${line("e2", "strokeColor=#000000;strokeWidth=1;")}</root></mxGraphModel>`,
    );
    const [first, second] = sections[0].edges!;
    expect(first).toMatchObject({ color: "#b85450", weight: "thick", arrowhead: "open" });
    expect(second.color).toBeUndefined();
    expect(second.weight).toBeUndefined();
  });
});

describe("editing several components at once", () => {
  it("sets technology, owner, shape and icon on every selected component, and leaves other boxes alone", () => {
    const { a, b } = twoConnected();
    store().addText({ x: 0, y: 200 });
    const text = store().selectedNodeIds[0];
    store().updateComponents([a, b, text], { technology: "Java", owner: "Payments team", shape: "database", icon: "database" });
    const byId = (id: string) => view().nodes.find((node) => node.id === id)!.data;
    for (const id of [a, b]) expect(byId(id)).toMatchObject({ technology: "Java", owner: "Payments team", shape: "database", icon: "database" });
    expect(byId(text)).not.toHaveProperty("technology");

    // Blank clears, "process" is the default shape, and no icon is none.
    store().updateComponents([a, b], { technology: "  ", shape: "process", icon: undefined });
    for (const id of [a, b]) {
      expect(byId(id)).not.toHaveProperty("technology");
      expect(byId(id)).not.toHaveProperty("shape");
      expect(byId(id)).not.toHaveProperty("icon");
      expect(byId(id)).toMatchObject({ owner: "Payments team" });
    }
  });
});

describe("the diagram's own icons", () => {
  it("adds an icon once, shows it on components, and names it in search", () => {
    const { a } = twoConnected();
    const key = store().addCustomIcon("Lambda", PNG)!;
    expect(store().addCustomIcon("Same picture again", PNG)).toBe(key);
    expect(store().diagram.icons).toHaveLength(1);
    store().updateNodeIcon(a, key);
    expect(iconLabel(key, store().diagram.icons)).toBe("Lambda");
    expect(searchDiagram(store().diagram, "lambda").some((result) => result.id === a)).toBe(true);
  });

  it("round-trips through a file, and drops icons whose picture isn't there", () => {
    const { a, b } = twoConnected();
    const key = store().addCustomIcon("Lambda", PNG)!;
    store().updateComponents([a, b], { icon: key });
    expect(roundTrip().fixes).toEqual([]);

    const raw = JSON.parse(JSON.stringify(store().diagram));
    raw.icons = [{ key, label: "Lambda", image: "data:image/svg+xml;base64,PHN2Zy8+" }];
    const { diagram, fixes } = parseDiagram(raw);
    expect(diagram.icons).toBeUndefined();
    expect(diagram.sections[0].nodes.some((node) => node.data.kind === "block" && node.data.icon)).toBe(false);
    expect(fixes.join(" ")).toMatch(/weren't valid pictures/);
    expect(fixes.join(" ")).toMatch(/Removed 2 icons from components/);
  });

  it("removing an icon takes it off every component, in one undo step", () => {
    const { a } = twoConnected();
    const key = store().addCustomIcon("Lambda", PNG)!;
    store().updateNodeIcon(a, key);
    store().removeCustomIcon(key);
    expect(store().diagram.icons).toBeUndefined();
    expect(view().nodes.find((node) => node.id === a)!.data).not.toHaveProperty("icon");
    store().undo();
    expect(view().nodes.find((node) => node.id === a)!.data).toMatchObject({ icon: key });
  });

  it("keeps only valid PNG icons with well-formed keys, and names them from their file", () => {
    expect(parseCustomIcons([{ key: "custom-a", label: " A ", image: PNG }, { key: "nope", label: "B", image: PNG }, { key: "custom-a", image: PNG }])).toEqual([
      { key: "custom-a", label: "A", image: PNG },
    ]);
    expect(iconNameFromFile("aws-lambda_64.svg")).toBe("aws lambda 64");
  });
});

describe("legend boxes", () => {
  it("is a text box that lists the legend, kept through a save", () => {
    store().addLegendBox({ x: 0, y: 0 });
    const box = view().nodes.find((node) => node.id === store().selectedNodeIds[0])!;
    expect(box.type).toBe("text");
    expect(box.data).toMatchObject({ kind: "text", label: "Legend", legend: "used" });
    store().updateTextStyle(box.id, { legend: "all" });
    const { diagram, fixes } = roundTrip();
    expect(fixes).toEqual([]);
    expect(diagram.sections[0].nodes[0].data).toMatchObject({ legend: "all" });
  });
});

describe("PDF paper sizes", () => {
  it("keeps the picture's own size on Fit to diagram", () => {
    expect(pdfPageLayout({ width: 900, height: 400 }, { paper: "fit", orientation: "auto" })).toEqual({
      pageWidth: 900, pageHeight: 400, x: 0, y: 0, width: 900, height: 400,
    });
  });

  it("turns the page the way the picture is wider, and fits it inside the margins, centred", () => {
    const layout = pdfPageLayout({ width: 2000, height: 800 }, { paper: "a4", orientation: "auto" });
    expect(layout.pageWidth).toBeGreaterThan(layout.pageHeight);
    expect(layout.width).toBeCloseTo(layout.pageWidth - 72);
    expect(layout.width / layout.height).toBeCloseTo(2000 / 800);
    expect(layout.y).toBeCloseTo((layout.pageHeight - layout.height) / 2);
  });

  it("follows a chosen orientation, and doesn't blow a small picture up past 2×", () => {
    const layout = pdfPageLayout({ width: 100, height: 50 }, { paper: "letter", orientation: "portrait" });
    expect(layout.pageWidth).toBe(612);
    expect(layout.width).toBe(200);
  });
});
