import { describe, expect, it } from "vitest";
import { buildVsdx, shapeGeometry, xmlText } from "@/lib/diagram/export/exportVisio";
import { LABEL_PLACES } from "@/lib/diagram/layout/labelPlace";
import { parseVisio } from "@/lib/diagram/import/importVisio";
import { zipReader } from "@/lib/diagram/import/zip";
import { parseXml } from "@/lib/diagram/import/xml";
import type { BlockNodeData, ContainerNodeData, Diagram, DiagramNode, TextNodeData } from "@/lib/diagram/types";

const block = (id: string, label: string, x: number, y: number, extra: Partial<BlockNodeData> = {}, node: Partial<DiagramNode> = {}): DiagramNode => ({
  id,
  type: "block",
  position: { x, y },
  size: { width: 160, height: 80 },
  ...node,
  data: { kind: "block", label, containerId: node.parentId ?? null, ...extra },
});

function sample(): Diagram {
  const now = "2026-12-21T00:00:00.000Z";
  return {
    schemaVersion: 1,
    id: "d1",
    name: "Payments <platform> & co",
    legend: [
      { key: "svc", label: "Service", color: "#3b82f6" },
      { key: "db", label: "Data store", color: "#10b981" },
    ],
    layers: [
      { id: "net", name: "Network" },
      { id: "sec", name: "Security", hidden: true, locked: true },
    ],
    fields: ["Cost", "SLA"],
    sections: [
      {
        id: "s1",
        name: "Current",
        nodes: [
          { id: "c1", type: "container", position: { x: 0, y: 0 }, size: { width: 600, height: 300 }, data: { kind: "container", label: "Core VPC", colorKey: "svc" } as ContainerNodeData },
          block("b1", "Orders API", 40, 60, { colorKey: "svc", technology: "Node.js", owner: "Team A", fields: { Cost: "$40", SLA: "99.9" }, link: "https://example.com/adr/1" }, { parentId: "c1", layer: "net", locked: true }),
          block("b2", "Orders DB", 360, 60, { colorKey: "db", shape: "database", description: "Primary store" }, { parentId: "c1" }),
          block("b3", "Approve?", 700, 60, { shape: "decision", rotation: 90 }),
          { id: "t1", type: "text", position: { x: 0, y: 360 }, size: { width: 200, height: 30 }, data: { kind: "text", label: "Heading", fontSize: 20, bold: true } as TextNodeData },
          {
            id: "l1",
            type: "text",
            position: { x: 300, y: 360 },
            size: { width: 216, height: 16 },
            data: { kind: "text", label: "", line: { start: "top-left", endMark: "arrow", style: "dashed" } } as TextNodeData,
          },
        ],
        edges: [
          { id: "e1", source: "b1", target: "b2", sourceSide: "right", targetSide: "left", label: "Writes", protocol: "TCP/5432", description: "Order rows", style: "dashed", weight: "thick", color: "#ff0000" },
          { id: "e2", source: "b2", target: "b3", direction: "none", shape: "straight" },
          { id: "e3", source: "b1", target: "b3", endMark: "one-many", startMark: "only-one", shape: "curved" },
        ],
      },
      {
        id: "s2",
        name: "Login flow",
        kind: "sequence",
        nodes: [],
        sequence: { participants: [], steps: [] } as never,
      },
    ],
    activeSectionId: "s1",
    createdAt: now,
    updatedAt: now,
  };
}

async function roundTrip(diagram: Diagram) {
  const { bytes, skipped } = buildVsdx(diagram, new Date("2026-12-21T00:00:00Z"));
  return { imported: await parseVisio(bytes), skipped, bytes };
}

describe("buildVsdx", () => {
  it("writes a well-formed Visio package: every part parses and every part the rels name exists", () => {
    const { bytes } = buildVsdx(sample());
    const zip = zipReader(bytes);
    for (const name of ["[Content_Types].xml", "_rels/.rels", "visio/document.xml", "visio/pages/pages.xml", "visio/pages/page1.xml", "docProps/core.xml"]) {
      expect(zip.names).toContain(name);
    }
    return Promise.all(
      zip.names.map(async (name) => {
        const text = await zip.read(name);
        expect(() => parseXml(text!), name).not.toThrow();
        for (const target of text!.matchAll(/PartName="\/([^"]+)"/g)) expect(zip.names, `${name} names ${target[1]}`).toContain(target[1]);
      }),
    );
  });

  it("comes back the same through the Visio import: shapes, containers, details, fields, layers and connections", async () => {
    const { imported, skipped } = await roundTrip(sample());
    expect(skipped).toEqual(["Login flow"]);
    expect(imported.sections.map((section) => section.name)).toEqual(["Current"]);
    const [page] = imported.sections;
    const byLabel = (label: string) => page.nodes.find((node) => node.data.label === label)!;

    const container = byLabel("Core VPC");
    expect(container.type).toBe("container");
    const api = byLabel("Orders API");
    expect(api.parentId).toBe(container.id);
    expect(api.data).toMatchObject({ technology: "Node.js", owner: "Team A", link: "https://example.com/adr/1", fields: { Cost: "$40", SLA: "99.9" } });
    expect(api.locked).toBe(true);
    expect(imported.layers.find((layer) => layer.id === api.layer)?.name).toBe("Network");
    expect(imported.layers.find((layer) => layer.name === "Security")).toMatchObject({ hidden: true, locked: true });
    expect(imported.fields).toEqual(["Cost", "SLA"]);

    // Categories keep their names and colours, not "Imported #…".
    const category = (node: DiagramNode) => imported.legend.find((entry) => entry.key === node.data.colorKey);
    expect(category(api)).toMatchObject({ label: "Service", color: "#3b82f6" });
    expect(category(byLabel("Orders DB"))).toMatchObject({ label: "Data store", color: "#10b981" });

    expect(byLabel("Orders DB").data).toMatchObject({ shape: "database", description: "Primary store" });
    const decision = byLabel("Approve?");
    expect(decision.data).toMatchObject({ shape: "decision", rotation: 90 });
    expect(decision.size).toEqual({ width: 160, height: 80 });
    // The page adds a margin round the drawing, so positions are compared with the container's (at 0, 0 before).
    expect({ x: decision.position.x - container.position.x, y: decision.position.y - container.position.y }).toEqual({ x: 700, y: 60 });

    expect(byLabel("Heading").type).toBe("text");
    expect(page.nodes.some((node) => node.data.kind === "text" && node.data.line?.endMark === "arrow" && node.data.line.style === "dashed")).toBe(true);

    const edges = page.edges ?? [];
    expect(edges).toHaveLength(3);
    const writes = edges.find((edge) => edge.label === "Writes")!;
    expect(writes).toMatchObject({ source: api.id, target: byLabel("Orders DB").id, protocol: "TCP/5432", description: "Order rows", style: "dashed", weight: "thick", color: "#ff0000", shape: "step" });
    expect(edges.find((edge) => edge.target === decision.id && edge.source === byLabel("Orders DB").id)).toMatchObject({ direction: "none", shape: "straight" });
    expect(edges.find((edge) => edge.shape === "curved")).toMatchObject({ startMark: "only-one", endMark: "one-many" });
  });

  it("keeps where things are: shapes in a container stay where they were in it, and sizes stay the same", async () => {
    const { imported } = await roundTrip(sample());
    const nodes = imported.sections[0].nodes;
    const container = nodes.find((node) => node.data.label === "Core VPC")!;
    for (const [label, at] of [["Orders API", { x: 40, y: 60 }], ["Orders DB", { x: 360, y: 60 }]] as const) {
      const node = nodes.find((candidate) => candidate.data.label === label)!;
      expect(node.parentId).toBe(container.id);
      expect(node.position).toEqual(at);
      expect(node.size).toEqual({ width: 160, height: 80 });
    }
    expect(container.size).toEqual({ width: 600, height: 300 });
  });

  it("keeps where each name goes, in and beside the shape, moved and turned", async () => {
    const looks: Partial<BlockNodeData>[] = [
      ...LABEL_PLACES.map(({ value }) => (value === "center" ? {} : { labelPlace: value })),
      { labelOffset: { x: 12, y: -9 } },
      { labelPlace: "top-left", labelOffset: { x: 5, y: 7 } },
      { labelPlace: "outside-bottom", labelOffset: { x: -30, y: 14 } },
      { labelPlace: "outside-right", shape: "decision", rotation: 90 },
      { labelPlace: "top", shape: "decision", rotation: 270, labelOffset: { x: 6, y: 3 } },
    ];
    const diagram = sample();
    diagram.sections = [{ id: "s1", name: "Names", nodes: looks.map((look, index) => block(`n${index}`, `N${index}`, index * 500, 0, look)), edges: [] }];
    const { imported } = await roundTrip(diagram);
    for (const [index, look] of looks.entries()) {
      const data = imported.sections[0].nodes.find((node) => node.data.label === `N${index}`)!.data as BlockNodeData;
      expect({ place: data.labelPlace, offset: data.labelOffset }, JSON.stringify(look)).toEqual({ place: look.labelPlace, offset: look.labelOffset });
    }
  });

  it("gives each internal design a page, linked from its component", async () => {
    const diagram = sample();
    const api = diagram.sections[0].nodes.find((node) => node.id === "b1")!;
    (api.data as BlockNodeData).detail = { nodes: [block("i1", "Handler", 0, 0), block("i2", "Cache", 300, 0)], edges: [{ id: "ie", source: "i1", target: "i2" }] };
    const { imported, bytes } = await roundTrip(diagram);
    expect(imported.sections.map((section) => section.name)).toEqual(["Current", "Current - Orders API (internal)"]);
    expect(imported.sections[1].edges).toHaveLength(1);
    const page1 = await zipReader(bytes).read("visio/pages/page1.xml");
    expect(page1).toContain('N="SubAddress" V="Current - Orders API (internal)"');
  });

  it("keeps hostile text as text", async () => {
    const diagram = sample();
    (diagram.sections[0].nodes[1].data as BlockNodeData).label = 'A"><Shape ID="99"/>&amp;\u0001';
    const { imported } = await roundTrip(diagram);
    expect(imported.sections[0].nodes.some((node) => node.data.label === 'A"><Shape ID="99"/>&amp;')).toBe(true);
    expect(xmlText("<&>\"")).toBe("&lt;&amp;&gt;&quot;");
  });

  it("refuses a diagram with only sequence tabs, which Visio can't take", () => {
    const diagram = sample();
    diagram.sections = diagram.sections.filter((section) => section.kind === "sequence");
    expect(() => buildVsdx(diagram)).toThrow(/sequence/);
  });

  it("draws every shape with a closed outline that starts where it ends", () => {
    for (const shape of ["process", "decision", "data", "triangle", "hexagon", "star", "arrow", "callout", "note", "subprocess"] as const) {
      const [outline] = shapeGeometry(shape);
      const first = outline.rows[0];
      const last = outline.rows.at(-1)!;
      expect(first.t).toBe("MoveTo");
      if (first.t !== "Ellipse" && last.t !== "Ellipse") expect(last.at).toEqual(first.at);
    }
  });
});
