import { describe, expect, it } from "vitest";
import { importDiagramFile, importVisioBytes, isVisioFile } from "@/lib/diagram/import/importFile";
import { ImportError } from "@/lib/diagram/import/importMermaid";
import { zipEntries } from "@/lib/diagram/import/zip";
import type { BlockNodeData, ContainerNodeData, DiagramNode, TextNodeData } from "@/lib/diagram/types";

/** A zip of `files`, deflated (as Visio writes them) or stored, built the way the format lays it out. */
async function zip(files: Record<string, string>, deflate = true): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = encoder.encode(text);
    const data = deflate ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()) : raw;
    const nameBytes = encoder.encode(name);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, deflate ? 8 : 0, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, deflate ? 8 : 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const all = new Uint8Array(offset + centralSize + 22);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const NS = 'xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const cell = (name: string, value: string | number) => `<Cell N="${name}" V="${value}"/>`;
const shape = (id: number, attrs: string, cells: Record<string, string | number>, inner = "") =>
  `<Shape ID="${id}" ${attrs}>${Object.entries(cells).map(([name, value]) => cell(name, value)).join("")}${inner}</Shape>`;
const box = (x: number, y: number, width = 1, height = 0.75) => ({ PinX: x, PinY: y, Width: width, Height: height });

/** A drawing as Visio saves one: masters (stencil shapes), the page list with its rels, and each page's shapes and glue. */
async function drawing(pageShapes: string, connects = "", { pageSheet = "", masters = true, styles = "", files: extra = {} as Record<string, string> } = {}) {
  const files: Record<string, string> = {
    "[Content_Types].xml": "<Types/>",
    "visio/document.xml": `<VisioDocument ${NS}><StyleSheets>${styles}</StyleSheets></VisioDocument>`,
    "visio/pages/pages.xml": `<Pages ${NS}><Page ID="0" NameU="Checkout" Name="Checkout"><PageSheet>${cell("PageWidth", 11)}${cell("PageHeight", 8.5)}${pageSheet}</PageSheet><Rel r:id="rId1"/></Page><Page ID="4" NameU="Background-1" Background="1"><Rel r:id="rId2"/></Page></Pages>`,
    "visio/pages/_rels/pages.xml.rels": `<Relationships><Relationship Id="rId1" Target="page1.xml"/><Relationship Id="rId2" Target="page2.xml"/></Relationships>`,
    "visio/pages/page1.xml": `<PageContents ${NS}><Shapes>${pageShapes}</Shapes><Connects>${connects}</Connects></PageContents>`,
    "visio/pages/page2.xml": `<PageContents ${NS}><Shapes>${shape(1, 'Type="Shape"', box(1, 1))}</Shapes></PageContents>`,
  };
  if (masters) {
    files["visio/masters/masters.xml"] = `<Masters ${NS}>${[
      [2, "Process"],
      [3, "Decision"],
      [4, "Dynamic connector"],
      [5, "Database"],
      [6, "Container 1"],
      [7, "Cloud"],
      [8, "Server"],
      [9, "Legend"],
    ]
      .map(([id, name]) => `<Master ID="${id}" NameU="${name}" Name="${name}"><Rel r:id="rId${id}"/></Master>`)
      .join("")}</Masters>`;
    files["visio/masters/_rels/masters.xml.rels"] = `<Relationships>${[2, 3, 4, 5, 6, 7, 8, 9].map((id) => `<Relationship Id="rId${id}" Target="master${id}.xml"/>`).join("")}</Relationships>`;
    // A master's own shape gives the size, fill and text a page shape doesn't set.
    files["visio/masters/master2.xml"] = `<MasterContents ${NS}><Shapes>${shape(5, 'Type="Shape"', { Width: 1, Height: 0.75, FillForegnd: "#dae8fc" })}</Shapes></MasterContents>`;
    files["visio/masters/master3.xml"] = `<MasterContents ${NS}><Shapes>${shape(5, 'Type="Shape"', { Width: 1, Height: 1 })}</Shapes></MasterContents>`;
    files["visio/masters/master4.xml"] = `<MasterContents ${NS}><Shapes>${shape(5, 'Type="Shape"', { BeginX: 0, EndX: 1, BeginY: 0, EndY: 0, EndArrow: 4 })}</Shapes></MasterContents>`;
    files["visio/masters/master5.xml"] = `<MasterContents ${NS}><Shapes>${shape(5, 'Type="Shape"', { Width: 0.75, Height: 1 }, "<Text>Database</Text>")}</Shapes></MasterContents>`;
    files["visio/masters/master6.xml"] = `<MasterContents ${NS}><Shapes>${shape(5, 'Type="Group"', { Width: 3, Height: 2 }, '<Section N="User"><Row N="msvStructureType"><Cell N="Value" V="Container"/></Row></Section>')}</Shapes></MasterContents>`;
    files["visio/masters/master7.xml"] = `<MasterContents ${NS}><Shapes>${shape(5, 'Type="Shape"', { Width: 1.5, Height: 1 })}</Shapes></MasterContents>`;
    files["visio/masters/master8.xml"] = `<MasterContents ${NS}><Shapes>${shape(5, 'Type="Shape"', { Width: 1, Height: 1 })}</Shapes></MasterContents>`;
    files["visio/masters/master9.xml"] = `<MasterContents ${NS}><Shapes>${shape(5, 'Type="Shape"', { Width: 2, Height: 1 })}</Shapes></MasterContents>`;
  }
  return zip({ ...files, ...extra });
}

/** A theme part as Visio writes one: the colour scheme, two variants, and fill styles that lighten or keep the colour. */
const THEME = `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:vt="http://schemas.microsoft.com/office/visio/2012/theme" name="Office">
<a:themeElements><a:clrScheme name="Office">
<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
<a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>
<a:accent1><a:srgbClr val="5B9BD5"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3>
<a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="4472C4"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6>
<a:extLst><a:ext uri="{1}"><vt:schemeID schemeEnum="33"/></a:ext><a:ext uri="{2}"><vt:variationClrSchemeLst>
<vt:variationClrScheme><vt:varColor1><a:srgbClr val="5B9BD5"/></vt:varColor1><vt:varColor2><a:srgbClr val="ED7D31"/></vt:varColor2></vt:variationClrScheme>
<vt:variationClrScheme><vt:varColor1><a:srgbClr val="70AD47"/></vt:varColor1><vt:varColor2><a:srgbClr val="FFC000"/></vt:varColor2></vt:variationClrScheme>
</vt:variationClrSchemeLst></a:ext></a:extLst></a:clrScheme>
<a:fmtScheme name="Office"><a:fillStyleLst>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
<a:solidFill><a:schemeClr val="phClr"><a:tint val="50000"/></a:schemeClr></a:solidFill>
<a:noFill/>
</a:fillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

const nodesOf = (result: Awaited<ReturnType<typeof importVisioBytes>>) => result.sections[0].nodes;
const named = (nodes: DiagramNode[], label: string) => nodes.find((node) => node.data.label === label)!;

describe("reading Visio drawings (.vsdx)", () => {
  it("knows a Visio file by its name", () => {
    expect(isVisioFile("Network.vsdx")).toBe(true);
    expect(isVisioFile("macro.VSDM")).toBe(true);
    expect(isVisioFile("old.vsd")).toBe(false);
  });

  it("reads a zip's parts, deflated or stored", async () => {
    for (const deflate of [true, false]) {
      const bytes = await zip({ "a.txt": "hello", "b/c.xml": "<x/>" }, deflate);
      expect([...zipEntries(bytes).keys()]).toEqual(["a.txt", "b/c.xml"]);
    }
  });

  it("turns a page into a tab: shapes as components in place, with their master's shape, size and fill", async () => {
    const bytes = await drawing(
      shape(1, 'Type="Shape" Master="2"', { PinX: 2, PinY: 7 }, "<Text>Web shop</Text>") +
        shape(2, 'Type="Shape" Master="3"', { PinX: 5, PinY: 7 }, "<Text>Paid?</Text>") +
        shape(3, 'Type="Shape" Master="5"', { PinX: 8, PinY: 7 }),
    );
    const result = await importVisioBytes(bytes, "Shop.vsdx");
    expect(result.name).toBe("Shop");
    // The background page isn't a tab.
    expect(result.sections.map((section) => section.name)).toEqual(["Checkout"]);
    const nodes = nodesOf(result);
    const shop = named(nodes, "Web shop");
    // 96 px an inch; y measured down from the top of an 8.5 in page.
    expect(shop.position).toEqual({ x: 144, y: 108 });
    expect(shop.size).toEqual({ width: 96, height: 72 });
    expect((named(nodes, "Paid?").data as BlockNodeData).shape).toBe("decision");
    // A master's text is the shape's when it has none of its own.
    expect((named(nodes, "Database").data as BlockNodeData).shape).toBe("database");
    // Fill colours become imported legend categories.
    expect(result.legend.map((entry) => entry.color)).toContain("#dae8fc");
    expect((shop.data as BlockNodeData).colorKey).toBe(result.legend.find((entry) => entry.color === "#dae8fc")!.key);
  });

  it("joins glued connectors as connections, keeping arrows, text and line look", async () => {
    const bytes = await drawing(
      shape(1, 'Type="Shape" Master="2"', { PinX: 2, PinY: 7 }, "<Text>Web</Text>") +
        shape(2, 'Type="Shape" Master="2"', { PinX: 6, PinY: 7 }, "<Text>API</Text>") +
        shape(3, 'Type="Shape" Master="4"', { BeginX: 2.5, BeginY: 7, EndX: 5.5, EndY: 7, LinePattern: 2, LineColor: "#ff0000" }, "<Text>Orders</Text>") +
        // Arrow at the start only: it points from API to Web.
        shape(4, 'Type="Shape" Master="4"', { BeginX: 2.5, BeginY: 6.8, EndX: 5.5, EndY: 6.8, BeginArrow: 4, EndArrow: 0 }),
      '<Connect FromSheet="3" FromCell="BeginX" ToSheet="1"/><Connect FromSheet="3" FromCell="EndX" ToSheet="2"/>' +
        '<Connect FromSheet="4" FromCell="BeginX" ToSheet="1"/><Connect FromSheet="4" FromCell="EndX" ToSheet="2"/>',
    );
    const result = await importVisioBytes(bytes);
    const nodes = nodesOf(result);
    const [orders, back] = result.sections[0].edges!;
    expect(orders).toMatchObject({ source: named(nodes, "Web").id, target: named(nodes, "API").id, label: "Orders", style: "dashed", color: "#ff0000", shape: "step" });
    expect(orders.direction).toBeUndefined();
    expect(back).toMatchObject({ source: named(nodes, "API").id, target: named(nodes, "Web").id });
  });

  it("puts shapes inside a Visio container in it, and keeps Shape Data, layers and locks", async () => {
    const bytes = await drawing(
      shape(1, 'Type="Group" Master="6"', { ...box(3, 5, 4, 3) }, "<Text>Back office</Text>") +
        shape(
          2,
          'Type="Shape" Master="2"',
          { PinX: 3, PinY: 5, LayerMember: "1", LockMoveX: 1, LockMoveY: 1 },
          '<Section N="Property"><Row N="Cost"><Cell N="Label" V="Cost"/><Cell N="Value" V="120"/></Row><Row N="Owner"><Cell N="Label" V="Owner"/><Cell N="Value" V="Payments team"/></Row><Row N="IP"><Cell N="Label" V="IP Address"/><Cell N="Value" V="0" F="No Formula"/></Row><Row N="Spares"><Cell N="Label" V="Spares"/><Cell N="Value" V="0"/></Row></Section><Text>Billing</Text>',
        ),
      "",
      { pageSheet: '<Section N="Layer"><Row IX="0"><Cell N="Name" V="Connector"/></Row><Row IX="1"><Cell N="Name" V="Finance"/><Cell N="Visible" V="0"/></Row></Section>' },
    );
    const result = await importVisioBytes(bytes);
    const nodes = nodesOf(result);
    const office = named(nodes, "Back office");
    const billing = named(nodes, "Billing");
    expect(office.type).toBe("container");
    expect(billing.parentId).toBe(office.id);
    expect((billing.data as BlockNodeData).containerId).toBe(office.id);
    // Owner is a detail every component has; Cost becomes one of the diagram's own fields.
    expect(billing.data.owner).toBe("Payments team");
    // A row never filled in (Visio writes V="0" F="No Formula") is left out; a real 0 is kept.
    expect(billing.data.fields).toEqual({ Cost: "120", Spares: "0" });
    expect(result.fields).toEqual(["Cost", "Spares"]);
    // Visio's own Connector layer is left out; Finance is kept, hidden as it was.
    expect(result.layers).toEqual([expect.objectContaining({ name: "Finance", hidden: true })]);
    expect(billing.layer).toBe(result.layers![0].id);
    expect(billing.locked).toBe(true);
    expect((office.data as ContainerNodeData).label).toBe("Back office");
  });

  it("opens a group of named shapes, keeps a named group as one, and turns a quarter-turned shape", async () => {
    const bytes = await drawing(
      shape(1, 'Type="Group"', box(3, 5, 4, 2), `<Shapes>${shape(10, 'Type="Shape"', box(1, 1), "<Text>Left</Text>")}${shape(11, 'Type="Shape"', box(3, 1), "<Text>Right</Text>")}</Shapes>`) +
        shape(2, 'Type="Group"', box(8, 5, 1, 1), `<Text>Server</Text><Shapes>${shape(20, 'Type="Shape"', box(0.5, 0.5, 0.5, 0.5))}</Shapes>`) +
        shape(3, 'Type="Shape" Master="7"', { PinX: 8, PinY: 2, Angle: -Math.PI / 2 }, "<Text>Internet</Text>"),
    );
    const nodes = nodesOf(await importVisioBytes(bytes));
    // The opened group's shapes are where they were on the page: the group's corner (1, 4) plus their own pins.
    expect(named(nodes, "Left").position).toEqual({ x: Math.round((1 + 1 - 0.5) * 96), y: Math.round((8.5 - (4 + 1 - 0.375) - 0.75) * 96) });
    expect(named(nodes, "Right")).toBeTruthy();
    expect(nodes.filter((node) => node.data.label === "Server")).toHaveLength(1);
    const cloud = named(nodes, "Internet");
    expect((cloud.data as BlockNodeData).shape).toBe("cloud");
    expect((cloud.data as BlockNodeData).rotation).toBe(90);
    expect(cloud.size).toEqual({ width: 96, height: 144 });
  });

  it("brings a line glued to nothing as a free line, and text-only shapes as text boxes", async () => {
    const bytes = await drawing(
      shape(1, 'Type="Shape"', { BeginX: 1, BeginY: 8, EndX: 4, EndY: 8, EndArrow: 1 }) +
        shape(2, 'Type="Shape"', { ...box(6, 8, 2, 0.4), FillPattern: 0, LinePattern: 0 }, "<Text>Checkout flow</Text>"),
      "",
      { masters: false },
    );
    const nodes = nodesOf(await importVisioBytes(bytes));
    const line = nodes.find((node) => node.data.kind === "text" && node.data.line)!;
    // Visio's line end 1 is an open arrow.
    expect((line.data as TextNodeData).line).toMatchObject({ start: "top-left", endMark: "open" });
    expect(line.size.width).toBe(3 * 96 + 16);
    const title = named(nodes, "Checkout flow");
    expect(title.type).toBe("text");
  });

  it("takes what a shape doesn't set from its styles, leaves out themed values, and reads Visio's colour numbers", async () => {
    const bytes = await drawing(
      // Style 2 ("None", based on 1) has no line or fill: a shape using it is a text box.
      shape(1, 'Type="Shape" LineStyle="2" FillStyle="2" TextStyle="2"', box(2, 7, 2, 0.4), "<Text>Heading</Text>") +
        shape(2, 'Type="Shape" FillStyle="1"', { ...box(5, 7), FillForegnd: 14 }, "<Text>Grey</Text>") +
        '<Shape ID="3" Type="Shape" FillStyle="1"><Cell N="PinX" V="8"/><Cell N="PinY" V="7"/><Cell N="FillForegnd" V="Themed" F="THEMEVAL()"/><Text>Themed</Text></Shape>',
      "",
      {
        masters: false,
        styles:
          '<StyleSheet ID="1" NameU="Normal"><Cell N="FillForegnd" V="#ffffff"/><Cell N="FillPattern" V="1"/><Cell N="LinePattern" V="1"/></StyleSheet>' +
          '<StyleSheet ID="2" NameU="None" LineStyle="1" FillStyle="1" TextStyle="1"><Cell N="FillPattern" V="0"/><Cell N="LinePattern" V="0"/></StyleSheet>',
      },
    );
    const result = await importVisioBytes(bytes);
    const nodes = nodesOf(result);
    expect(named(nodes, "Heading").type).toBe("text");
    const colorOf = (label: string) => result.legend.find((entry) => entry.key === (named(nodes, label).data as BlockNodeData).colorKey)?.color;
    expect(colorOf("Grey")).toBe("#c0c0c0");
    // "Themed" isn't a colour: the style's white is used.
    expect(colorOf("Themed")).toBe("#ffffff");
  });

  it("brings Visio's line ends as the matching marks: open and hollow arrows, diamonds, crow's feet", async () => {
    const between = (id: number, cells: Record<string, number>) =>
      shape(id, 'Type="Shape" Master="4"', { BeginX: 2, BeginY: 5, EndX: 6, EndY: 5, ...cells });
    const bytes = await drawing(
      shape(1, 'Type="Shape" Master="2"', { PinX: 2, PinY: 5 }, "<Text>Order</Text>") +
        shape(2, 'Type="Shape" Master="2"', { PinX: 6, PinY: 5 }, "<Text>Line</Text>") +
        between(10, { BeginArrow: 0, EndArrow: 1 }) +
        between(11, { BeginArrow: 0, EndArrow: 14 }) +
        between(12, { BeginArrow: 11, EndArrow: 22 }) +
        between(13, { BeginArrow: 25, EndArrow: 29 }) +
        // A mark only at the start: the connection points the other way.
        between(14, { BeginArrow: 13, EndArrow: 0 }) +
        between(15, { BeginArrow: 0, EndArrow: 0 }),
      [10, 11, 12, 13, 14, 15].map((id) => `<Connect FromSheet="${id}" FromCell="BeginX" ToSheet="1"/><Connect FromSheet="${id}" FromCell="EndX" ToSheet="2"/>`).join(""),
    );
    const result = await importVisioBytes(bytes);
    const nodes = nodesOf(result);
    const order = named(nodes, "Order").id;
    const edges = result.sections[0].edges!;
    const ends = edges.map(({ direction, arrowhead, startMark, endMark }) => ({ direction, arrowhead, startMark, endMark }));
    expect(ends).toEqual([
      { direction: undefined, arrowhead: "open", startMark: undefined, endMark: undefined },
      { direction: undefined, arrowhead: undefined, startMark: "none", endMark: "hollow" },
      { direction: undefined, arrowhead: undefined, startMark: "diamond", endMark: "diamond-open" },
      { direction: undefined, arrowhead: undefined, startMark: "only-one", endMark: "zero-many" },
      { direction: undefined, arrowhead: undefined, startMark: undefined, endMark: undefined },
      { direction: "none", arrowhead: undefined, startMark: undefined, endMark: undefined },
    ]);
    expect(edges[4].target).toBe(order);
    expect(result.fixes.join(" ")).not.toMatch(/plain arrows/);
  });

  it("fills a themed shape with its theme's colour, by quick style, fill style and the page's variant", async () => {
    const themed = (id: number, x: number, cells: Record<string, number>, text: string) =>
      `<Shape ID="${id}" Type="Shape"><Cell N="PinX" V="${x}"/><Cell N="PinY" V="5"/><Cell N="FillForegnd" V="Themed" F="THEMEVAL()"/>${Object.entries(cells)
        .map(([name, value]) => cell(name, value))
        .join("")}<Text>${text}</Text></Shape>`;
    const page = (variant: number) =>
      themed(1, 2, { QuickStyleFillColor: 100, QuickStyleFillMatrix: 1 }, "Default") +
      themed(2, 4, { QuickStyleFillColor: 3, QuickStyleFillMatrix: 1 }, "Accent 2") +
      themed(3, 6, { QuickStyleFillColor: 2, QuickStyleFillMatrix: 2 }, "Light accent 1") +
      themed(4, 8, { QuickStyleFillColor: 2, QuickStyleFillMatrix: 3 }, "No fill") +
      `<!-- variant ${variant} -->`;
    const build = (pageSheet: string, withTheme = true) =>
      drawing(page(0), "", {
        masters: false,
        pageSheet,
        files: withTheme
          ? {
              "visio/_rels/document.xml.rels": `<Relationships><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/></Relationships>`,
              "visio/theme/theme1.xml": THEME,
            }
          : {},
      });
    const fills = async (bytes: Uint8Array) => {
      const result = await importVisioBytes(bytes);
      const nodes = nodesOf(result);
      return ["Default", "Accent 2", "Light accent 1", "No fill"].map((label) => {
        const key = (named(nodes, label).data as BlockNodeData).colorKey;
        return key ? result.legend.find((entry) => entry.key === key)?.color : "none";
      });
    };
    // The page names theme 33: variant 0's first colour, accent 2, accent 1 tinted half way to white, no fill.
    expect(await fills(await build(cell("ThemeIndex", 33)))).toEqual(["#5b9bd5", "#ed7d31", "#adcdea", "none"]);
    // The page's second variant changes the default colour, not the named accent.
    expect((await fills(await build(cell("ThemeIndex", 33) + cell("VariationColorIndex", 1)))).slice(0, 2)).toEqual(["#70ad47", "#ed7d31"]);
    // A page naming no theme it has, or a drawing with none, is white, as Visio shows it.
    expect((await fills(await build(cell("ThemeIndex", 7))))[0]).toBe("#ffffff");
    expect((await fills(await build("", false)))[0]).toBe("#ffffff");
  });

  it("leaves out hidden and never-filled Shape Data, shows Booleans as Visio does, and keeps text fields' values", async () => {
    const bytes = await drawing(
      shape(
        1,
        'Type="Shape" Master="2"',
        { PinX: 3, PinY: 5 },
        '<Section N="Property">' +
          '<Row N="Class"><Cell N="Label" V="ShapeClass"/><Cell N="Value" V="Equipment"/><Cell N="Invisible" V="1"/></Row>' +
          '<Row N="IP"><Cell N="Label" V="IP Address"/><Cell N="Value" V="0" F="No Formula"/></Row>' +
          '<Row N="Live"><Cell N="Label" V="In service"/><Cell N="Value" V="1"/><Cell N="Type" V="3"/></Row>' +
          '</Section><Text>Due <fld IX="0">18/12/2026</fld> at noon<fld IX="1"/></Text>',
      ),
    );
    const result = await importVisioBytes(bytes);
    const node = nodesOf(result)[0];
    expect(node.data.label).toBe("Due 18/12/2026 at noon");
    expect(node.data.fields).toEqual({ "In service": "TRUE" });
    expect(result.fields).toEqual(["In service"]);
  });

  it("names a shape with no text after its master when that says what it is, and doesn't mistake names for shapes", async () => {
    const bytes = await drawing(
      shape(1, 'Type="Shape" Master="8"', { PinX: 2, PinY: 5 }) + shape(2, 'Type="Shape" Master="2"', { PinX: 5, PinY: 5 }) + shape(3, 'Type="Shape" Master="9"', { PinX: 8, PinY: 5 }),
    );
    const nodes = nodesOf(await importVisioBytes(bytes));
    expect(nodes.map((node) => node.data.label)).toEqual(["Server", "Untitled", "Legend"]);
    // "Legend" ends in "end" but isn't a Start/End terminal.
    expect((named(nodes, "Legend").data as BlockNodeData).shape).toBeUndefined();
  });

  it("joins a line that only touches two shapes, as tools that don't glue leave them", async () => {
    const bytes = await drawing(
      shape(1, 'Type="Shape" Master="2"', { PinX: 2, PinY: 5 }, "<Text>Web</Text>") +
        shape(2, 'Type="Shape" Master="2"', { PinX: 6, PinY: 5 }, "<Text>API</Text>") +
        // From Web's right edge (2.5) to just short of API's left edge (5.5): joined, with its arrow and text.
        shape(3, 'Type="Shape"', { BeginX: 2.5, BeginY: 5, EndX: 5.46, EndY: 5, EndArrow: 4 }, "<Text>calls</Text>") +
        // Glued at its begin, its end lying on Web.
        shape(4, 'Type="Shape" Master="4"', { BeginX: 6, BeginY: 4.6, EndX: 2, EndY: 4.8 }) +
        // In open space: still a free line.
        shape(5, 'Type="Shape"', { BeginX: 1, BeginY: 1, EndX: 4, EndY: 1 }),
      '<Connect FromSheet="4" FromCell="BeginX" ToSheet="2"/>',
    );
    const result = await importVisioBytes(bytes);
    const nodes = nodesOf(result);
    const edges = result.sections[0].edges ?? [];
    expect(edges).toHaveLength(2);
    expect(edges[0]).toMatchObject({ source: named(nodes, "Web").id, target: named(nodes, "API").id, label: "calls" });
    expect(edges[1]).toMatchObject({ source: named(nodes, "API").id, target: named(nodes, "Web").id });
    expect(nodes.filter((node) => node.data.kind === "text" && node.data.line)).toHaveLength(1);
    expect(result.fixes.join(" ")).toMatch(/Joined 2 lines/);
  });

  it("joins a connector glued to a container's heading to the container", async () => {
    const bytes = await drawing(
      shape(1, 'Type="Group" Master="6"', box(3, 5, 4, 3), `<Text>Back office</Text><Shapes>${shape(10, 'Type="Shape"', box(2, 2.8, 4, 0.4))}</Shapes>`) +
        shape(2, 'Type="Shape" Master="2"', { PinX: 9, PinY: 5 }, "<Text>Partner</Text>") +
        shape(3, 'Type="Shape" Master="4"', { BeginX: 8.5, BeginY: 5, EndX: 5, EndY: 6.3 }),
      '<Connect FromSheet="3" FromCell="BeginX" ToSheet="2"/><Connect FromSheet="3" FromCell="EndX" ToSheet="10"/>',
    );
    const result = await importVisioBytes(bytes);
    const nodes = nodesOf(result);
    expect(result.sections[0].edges).toEqual([expect.objectContaining({ source: named(nodes, "Partner").id, target: named(nodes, "Back office").id })]);
  });

  it("leaves out pictures that stand for nothing, but keeps one that connectors are glued to", async () => {
    const bytes = await drawing(
      shape(1, 'Type="Foreign"', box(2, 7)) +
        shape(2, 'Type="Foreign"', box(2, 4)) +
        shape(3, 'Type="Shape" Master="2"', { PinX: 6, PinY: 4 }, "<Text>App</Text>") +
        shape(4, 'Type="Shape" Master="4"', { BeginX: 2.5, BeginY: 4, EndX: 5.5, EndY: 4 }),
      '<Connect FromSheet="4" FromCell="BeginX" ToSheet="2"/><Connect FromSheet="4" FromCell="EndX" ToSheet="3"/>',
    );
    const result = await importVisioBytes(bytes);
    const nodes = nodesOf(result);
    expect(nodes.map((node) => node.data.label).sort()).toEqual(["App", "Picture"]);
    expect(result.sections[0].edges).toHaveLength(1);
    expect(result.fixes.join(" ")).toMatch(/Left out 1 picture/);
  });

  it("finds parts by absolute or relative paths, as other tools write them", async () => {
    const bytes = await drawing(shape(1, 'Type="Shape"', box(2, 5), "<Text>Moved</Text>"), "", {
      masters: false,
      files: {
        "visio/pages/_rels/pages.xml.rels": `<Relationships><Relationship Id="rId1" Target="/visio/pages/sheet%201.xml"/><Relationship Id="rId2" Target="../pages/page2.xml"/></Relationships>`,
        "visio/pages/sheet 1.xml": `<PageContents ${NS}><Shapes>${shape(1, 'Type="Shape"', box(2, 5), "<Text>Found</Text>")}</Shapes></PageContents>`,
      },
    });
    const result = await importVisioBytes(bytes);
    expect(nodesOf(result).map((node) => node.data.label)).toEqual(["Found"]);
  });

  it("says what to do with a stencil or a file in Visio's older format", async () => {
    const stencil = await zip({ "visio/masters/masters.xml": `<Masters ${NS}><Master ID="1" NameU="Server"/></Masters>` });
    await expect(importVisioBytes(stencil)).rejects.toThrow(/stencil/);
    await expect(importDiagramFile(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], "Network.vsd"))).rejects.toThrow(/Save As › Visio Drawing \(\.vsdx\)/);
    expect(isVisioFile("Template.vstx")).toBe(true);
  });

  it("says what's wrong with a file that isn't a .vsdx", async () => {
    await expect(importVisioBytes(new TextEncoder().encode("not a zip"))).rejects.toThrow(ImportError);
    await expect(importVisioBytes(await zip({ "word/document.xml": "<w/>" }))).rejects.toThrow(/isn't a Visio drawing/);
  });
});
