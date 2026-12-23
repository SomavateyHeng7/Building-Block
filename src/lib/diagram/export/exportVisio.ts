import { createZip } from "@/lib/editor/zip";
import { absolutePosition, suggestConnectionSides } from "../layout/layout";
import { OUTSIDE_LABEL_WIDTH, labelCentre, labelPlaceInfo } from "../layout/labelPlace";
import { freeLineEnds } from "../freeLine";
import { lineEnds } from "../lineEnds";
import type { BlockNodeData, BlockShape, ConnectionSide, ConnectionWeight, Diagram, DiagramEdge, DiagramNode, LineEndMark, Position } from "../types";

/**
 * Writes the diagram as a Visio drawing (.vsdx), the reverse of `importVisio`: a page per architecture tab and one
 * per internal design, so people who work in Visio can open, edit and present it there.
 *
 * - Components become shapes drawn with their own geometry (no stencil needed): flowchart and basic shapes keep their
 *   outline, size, rotation, fill (the legend colour), outline and text style. Geometry is written as formulas of
 *   Width and Height, so a shape still draws right when resized in Visio.
 * - Containers become Visio containers (`msvStructureType`), with their members related to them, so moving one in
 *   Visio moves what's inside.
 * - Connections become dynamic connectors glued to both shapes, so Visio keeps them attached and re-routes them.
 * - Category, technology, owner, description, notes, link, alt text and the diagram's own fields become Shape Data;
 *   a connection's protocol and description too. Links and internal designs become hyperlinks.
 * - Layers become page layers, locked shapes stay locked. Text boxes and free lines come across as they are.
 *
 * Sequence tabs have no Visio equivalent without UML stencils, so they're left out and named in `skipped`.
 * Inches throughout: 96 canvas pixels to the inch, y measured up from the page's foot, as Visio does.
 */

export interface VisioExport {
  bytes: Uint8Array;
  /** Tabs that couldn't be written (sequence tabs), by name. */
  skipped: string[];
}

const SCALE = 96;
/** Room round the drawing on each page, in inches. */
const MARGIN = 0.5;
const NS = 'xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML_HEAD = '<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n';

/** Text as XML, without the control characters XML 1.0 can't hold. */
export function xmlText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A number as Visio writes it: plain decimals, no exponent, no needless digits. */
const n = (value: number) => {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};

function cell(name: string, value: string | number, extra: { f?: string; u?: string } = {}): string {
  const v = typeof value === "number" ? n(value) : xmlText(value);
  return `<Cell N="${name}" V="${v}"${extra.u ? ` U="${extra.u}"` : ""}${extra.f ? ` F="${xmlText(extra.f)}"` : ""}/>`;
}

const hex = (color: string | undefined) => (color && /^#[0-9a-f]{6}$/i.test(color) ? color.toUpperCase() : undefined);

// ─── Geometry ────────────────────────────────────────────────────────────────────────────────────────────────

/** A point as fractions of the shape's width and height, from its bottom-left corner (Visio's local coordinates). */
type F = [number, number];
type GeometryRow =
  | { t: "MoveTo" | "LineTo"; at: F }
  /** An arc of an ellipse to `at`, through `via`; `ratio` is its width over its height, in fractions. */
  | { t: "EllipticalArcTo"; at: F; via: F; ratio: number }
  | { t: "Ellipse" };
interface Geometry {
  rows: GeometryRow[];
  /** A line drawn over the shape, not part of its fill (a cylinder's rim, a subprocess's bars). */
  noFill?: boolean;
}

const polygon = (...points: F[]): Geometry => ({
  rows: [{ t: "MoveTo", at: points[0] }, ...points.slice(1).map((at): GeometryRow => ({ t: "LineTo", at })), { t: "LineTo", at: points[0] }],
});
const line = (from: F, to: F): Geometry => ({ noFill: true, rows: [{ t: "MoveTo", at: from }, { t: "LineTo", at: to }] });
const RECT = polygon([0, 0], [1, 0], [1, 1], [0, 1]);

function star(): Geometry {
  const points: F[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 ? 0.2 : 0.5;
    points.push([0.5 + radius * Math.cos(angle), 0.5 + radius * Math.sin(angle)]);
  }
  return polygon(...points);
}

/** Each shape's outline, after the drawings in `shapes.ts`. */
export function shapeGeometry(shape: BlockShape | undefined): Geometry[] {
  switch (shape) {
    case "decision":
      return [polygon([0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5])];
    case "data":
      return [polygon([0, 0], [0.85, 0], [1, 1], [0.15, 1])];
    case "document":
      return [
        {
          rows: [
            { t: "MoveTo", at: [0, 0.1] },
            { t: "EllipticalArcTo", at: [0.5, 0.1], via: [0.25, 0], ratio: 0.25 / 0.1 },
            { t: "EllipticalArcTo", at: [1, 0.1], via: [0.75, 0.2], ratio: 0.25 / 0.1 },
            { t: "LineTo", at: [1, 1] },
            { t: "LineTo", at: [0, 1] },
            { t: "LineTo", at: [0, 0.1] },
          ],
        },
      ];
    case "database":
      return [
        {
          rows: [
            { t: "MoveTo", at: [0, 0.1] },
            { t: "LineTo", at: [0, 0.9] },
            { t: "EllipticalArcTo", at: [1, 0.9], via: [0.5, 1], ratio: 0.5 / 0.1 },
            { t: "LineTo", at: [1, 0.1] },
            { t: "EllipticalArcTo", at: [0, 0.1], via: [0.5, 0], ratio: 0.5 / 0.1 },
          ],
        },
        { noFill: true, rows: [{ t: "MoveTo", at: [0, 0.9] }, { t: "EllipticalArcTo", at: [1, 0.9], via: [0.5, 0.8], ratio: 0.5 / 0.1 }] },
      ];
    case "subprocess":
      return [RECT, line([0.1, 0], [0.1, 1]), line([0.9, 0], [0.9, 1])];
    case "ellipse":
    case "cloud":
      return [{ rows: [{ t: "Ellipse" }] }];
    case "triangle":
      return [polygon([0, 0], [1, 0], [0.5, 1])];
    case "hexagon":
      return [polygon([0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5])];
    case "star":
      return [star()];
    case "arrow":
      return [polygon([0, 0.3], [0.6, 0.3], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.7], [0, 0.7])];
    case "callout":
      return [polygon([0, 0.25], [0.2, 0.25], [0.1, 0], [0.4, 0.25], [1, 0.25], [1, 1], [0, 1])];
    case "note":
      return [polygon([0, 0], [1, 0], [1, 0.8], [0.8, 1], [0, 1]), { noFill: true, rows: [{ t: "MoveTo", at: [0.8, 1] }, { t: "LineTo", at: [0.8, 0.8] }, { t: "LineTo", at: [1, 0.8] }] }];
    default:
      return [RECT];
  }
}

function geometryXml(geometries: Geometry[], width: number, height: number): string {
  const x = (f: number) => cell("X", f * width, { f: `Width*${n(f)}` });
  const y = (f: number) => cell("Y", f * height, { f: `Height*${n(f)}` });
  return geometries
    .map((geometry, index) => {
      const rows = geometry.rows
        .map((row, ix) => {
          const at = `T="${row.t}" IX="${ix + 1}"`;
          if (row.t === "Ellipse") {
            return `<Row ${at}>${x(0.5)}${y(0.5)}${cell("A", width, { f: "Width*1" })}${cell("B", height / 2, { f: "Height*0.5" })}${cell("C", width / 2, { f: "Width*0.5" })}${cell("D", height, { f: "Height*1" })}</Row>`;
          }
          if (row.t === "EllipticalArcTo") {
            // C is the ellipse's axis angle (0: along x); D its x axis over its y axis, in inches.
            const d = (row.ratio * width) / Math.max(height, 1e-6);
            return `<Row ${at}>${x(row.at[0])}${y(row.at[1])}${cell("A", row.via[0] * width, { f: `Width*${n(row.via[0])}` })}${cell("B", row.via[1] * height, { f: `Height*${n(row.via[1])}` })}${cell("C", 0)}${cell("D", d, { f: `Width/Height*${n(row.ratio)}` })}</Row>`;
          }
          return `<Row ${at}>${x(row.at[0])}${y(row.at[1])}</Row>`;
        })
        .join("");
      return `<Section N="Geometry" IX="${index}">${cell("NoFill", geometry.noFill ? 1 : 0)}${cell("NoLine", 0)}${cell("NoShow", 0)}${rows}</Section>`;
    })
    .join("");
}

// ─── Lines ───────────────────────────────────────────────────────────────────────────────────────────────────

/** The marks here as Visio's line-end numbers (the ones `importVisio` reads back as the same mark). */
const LINE_END_NUMBER: Record<LineEndMark, number> = {
  none: 0,
  arrow: 13,
  open: 1,
  hollow: 14,
  circle: 10,
  diamond: 11,
  "diamond-open": 22,
  one: 24,
  "only-one": 25,
  many: 27,
  "one-many": 28,
  "zero-many": 29,
  "zero-one": 30,
};

/** Line weights in inches; `importVisio` reads ≥ 0.02 as thick and ≥ 0.04 as heavy. */
const LINE_WEIGHT: Record<ConnectionWeight | "normal", number> = { thin: 0.007, normal: 0.0104, thick: 0.025, heavy: 0.045 };

/** Where a connection leaves or joins a box: on `side`, `at` of the way along it (the middle by default). */
function sidePoint(box: { x: number; y: number; width: number; height: number }, side: ConnectionSide, at = 0.5): Position {
  switch (side) {
    case "left":
      return { x: box.x, y: box.y + box.height * at };
    case "right":
      return { x: box.x + box.width, y: box.y + box.height * at };
    case "top":
      return { x: box.x + box.width * at, y: box.y };
    case "bottom":
      return { x: box.x + box.width * at, y: box.y + box.height };
  }
}

/** The corners of a right-angled line from `begin` to `end`, leaving and joining along the sides' directions. */
function stepPoints(begin: Position, beginSide: ConnectionSide, end: Position, endSide: ConnectionSide): Position[] {
  const across = (side: ConnectionSide) => side === "left" || side === "right";
  if (across(beginSide) && across(endSide)) {
    const mid = (begin.x + end.x) / 2;
    return [{ x: mid, y: begin.y }, { x: mid, y: end.y }];
  }
  if (!across(beginSide) && !across(endSide)) {
    const mid = (begin.y + end.y) / 2;
    return [{ x: begin.x, y: mid }, { x: end.x, y: mid }];
  }
  return across(beginSide) ? [{ x: end.x, y: begin.y }] : [{ x: begin.x, y: end.y }];
}

// ─── Pages ───────────────────────────────────────────────────────────────────────────────────────────────────

interface PageSource {
  name: string;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

interface PageOut {
  name: string;
  width: number;
  height: number;
  xml: string;
}

/** A Shape Data row name: letters, digits and underscores, unique on the shape. */
function rowName(label: string, taken: Set<string>): string {
  const base = label.replace(/[^A-Za-z0-9_]/g, "_").replace(/^(?=\d)/, "_") || "Data";
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base}_${i}`;
  taken.add(name.toLowerCase());
  return name;
}

function shapeDataXml(rows: [string, string | undefined][]): string {
  const taken = new Set<string>();
  const kept = rows.filter((row): row is [string, string] => !!row[1]?.trim());
  if (!kept.length) return "";
  return `<Section N="Property">${kept
    .map(([label, value]) => `<Row N="${rowName(label, taken)}">${cell("Value", value, { u: "STR" })}${cell("Prompt", "")}${cell("Label", label)}${cell("Type", 0)}</Row>`)
    .join("")}</Section>`;
}

function hyperlinksXml(links: { description: string; address?: string; page?: string }[]): string {
  if (!links.length) return "";
  return `<Section N="Hyperlink">${links
    .map(
      (link, index) =>
        `<Row N="Row_${index + 1}">${cell("Description", link.description)}${link.address ? cell("Address", link.address) : ""}${link.page ? cell("SubAddress", link.page) : ""}${cell("NewWindow", 0)}${cell("Default", index === 0 ? 1 : 0)}</Row>`,
    )
    .join("")}</Section>`;
}

function characterXml(style: { size?: number; color?: string; bold?: boolean; italic?: boolean }): string {
  const sizePx = style.size ?? 12;
  const bits = (style.bold ? 1 : 0) | (style.italic ? 2 : 0);
  return `<Section N="Character"><Row IX="0">${cell("Size", sizePx / SCALE, { u: "PT" })}${hex(style.color) ? cell("Color", hex(style.color)!) : ""}${cell("Style", bits)}</Row></Section>`;
}

function paragraphXml(align: "left" | "center" | "right"): string {
  return `<Section N="Paragraph"><Row IX="0">${cell("HorzAlign", align === "left" ? 0 : align === "right" ? 2 : 1)}</Row></Section>`;
}

const TEXT_ACROSS = { start: "left", middle: "center", end: "right" } as const;
/** A name beside the shape is set against it: one to the left ends at it, one above sits on it. */
const OPPOSITE = { start: "end", middle: "middle", end: "start" } as const;
const TEXT_DOWN = { start: 0, middle: 1, end: 2 } as const;

/**
 * Where a component's name goes, as Visio's text block (the Txt cells). The usual middle needs only the alignment. A
 * placed name in a turned shape has its block turned back, so it's upright and where it is here.
 */
function textBlockXml(data: BlockNodeData, box: { width: number; height: number }, w: number, h: number, lines: number): string {
  const place = labelPlaceInfo(data.labelPlace);
  const vertical = cell("VerticalAlign", TEXT_DOWN[place.outside ? OPPOSITE[place.y] : place.y]);
  if (!data.labelPlace && !data.labelOffset) return vertical;
  // Inside, the block is the whole shape and the alignment does the rest; beside it, room for the text.
  const above = place.outside === "top" || place.outside === "bottom";
  const size = !place.outside
    ? { width: box.width, height: box.height }
    : { width: above ? Math.max(box.width, OUTSIDE_LABEL_WIDTH) : OUTSIDE_LABEL_WIDTH, height: Math.ceil(lines * (data.fontSize ?? 12) * 1.25 + 12) };
  const centre = place.outside ? labelCentre(place.value, box, size) : { x: box.width / 2, y: box.height / 2 };
  // From the shape's middle, y up, then into the shape's own turned axes.
  const x = (centre.x + (data.labelOffset?.x ?? 0) - box.width / 2) / SCALE;
  const y = -(centre.y + (data.labelOffset?.y ?? 0) - box.height / 2) / SCALE;
  const turn = ((data.rotation ?? 0) * Math.PI) / 180;
  const tw = size.width / SCALE;
  const th = size.height / SCALE;
  return [
    vertical,
    cell("TxtPinX", w / 2 + x * Math.cos(turn) - y * Math.sin(turn)),
    cell("TxtPinY", h / 2 + x * Math.sin(turn) + y * Math.cos(turn)),
    cell("TxtWidth", tw),
    cell("TxtHeight", th),
    cell("TxtLocPinX", tw / 2, { f: "TxtWidth*0.5" }),
    cell("TxtLocPinY", th / 2, { f: "TxtHeight*0.5" }),
    cell("TxtAngle", turn),
  ].join("");
}

const textXml = (text: string) => (text ? `<Text>${xmlText(text)}</Text>` : "");

function buildPage(diagram: Diagram, source: PageSource, pageOf: (componentId: string) => string | undefined): PageOut {
  const { nodes, edges } = source;
  const layers = diagram.layers ?? [];
  const legend = new Map(diagram.legend.map((entry) => [entry.key, entry]));

  // Every box where it is on the canvas.
  const boxes = new Map(
    nodes.map((node) => {
      const at = absolutePosition(node, nodes);
      return [node.id, { x: at.x, y: at.y, width: node.size.width, height: node.size.height }];
    }),
  );
  const all = [...boxes.values()];
  const minX = all.length ? Math.min(...all.map((box) => box.x)) : 0;
  const minY = all.length ? Math.min(...all.map((box) => box.y)) : 0;
  const maxX = all.length ? Math.max(...all.map((box) => box.x + box.width)) : SCALE * 8;
  const maxY = all.length ? Math.max(...all.map((box) => box.y + box.height)) : SCALE * 6;
  const width = Math.max(1, (maxX - minX) / SCALE + 2 * MARGIN);
  const height = Math.max(1, (maxY - minY) / SCALE + 2 * MARGIN);
  const X = (px: number) => (px - minX) / SCALE + MARGIN;
  const Y = (py: number) => height - ((py - minY) / SCALE + MARGIN);

  // Shape ids: back to front, as Visio stacks them in the order written. Containers (outer first), then
  // components and text, then lines on top.
  const depth = (node: DiagramNode) => {
    let count = 0;
    for (let at = node.parentId; at && count < 50; at = nodes.find((candidate) => candidate.id === at)?.parentId) count += 1;
    return count;
  };
  const ordered = [
    ...nodes.filter((node) => node.type === "container").sort((a, b) => depth(a) - depth(b)),
    ...nodes.filter((node) => node.type === "block"),
    ...nodes.filter((node) => node.type === "text"),
  ];
  const ids = new Map<string, number>();
  let next = 1;
  for (const node of ordered) ids.set(node.id, next++);
  const edgeIds = new Map(edges.map((edge) => [edge.id, next++]));

  // Container membership both ways, so Visio moves a container's shapes with it.
  const members = new Map<string, number[]>();
  for (const node of nodes) {
    const parent = node.parentId ? nodes.find((candidate) => candidate.id === node.parentId) : undefined;
    if (parent?.type !== "container") continue;
    members.set(parent.id, [...(members.get(parent.id) ?? []), ids.get(node.id)!]);
  }

  const common = (node: DiagramNode) => {
    const layerIndex = node.layer ? layers.findIndex((layer) => layer.id === node.layer) : -1;
    const parent = node.parentId ? nodes.find((candidate) => candidate.id === node.parentId) : undefined;
    const inside = members.get(node.id);
    return [
      layerIndex >= 0 ? cell("LayerMember", String(layerIndex)) : "",
      node.locked ? ["LockMoveX", "LockMoveY", "LockWidth", "LockHeight", "LockRotate", "LockDelete"].map((name) => cell(name, 1)).join("") : "",
      inside
        ? cell("Relationships", 0, { f: `SUM(${inside.map((id) => `DEPENDSON(1,Sheet.${id}!SheetRef())`).join(",")})` })
        : parent?.type === "container"
          ? cell("Relationships", 0, { f: `SUM(DEPENDSON(4,Sheet.${ids.get(parent.id)}!SheetRef()))` })
          : "",
    ].join("");
  };

  const shapes: string[] = [];
  for (const node of ordered) {
    const id = ids.get(node.id)!;
    const box = boxes.get(node.id)!;
    const data = node.data;
    const fields = (diagram.fields ?? []).map((field): [string, string | undefined] => [field, data.fields?.[field]]);
    const details: [string, string | undefined][] = [
      ["Technology", data.technology],
      ["Owner", data.owner],
      ["Description", data.description],
      ["Notes", data.notes],
      ["Link", data.link],
      ["Alt text", data.alt],
    ];

    if (data.kind === "text" && data.line) {
      // A free line: a 1-D shape from its start corner to the opposite one.
      const ends = freeLineEnds(data.line.start, node.size);
      const begin = { x: X(box.x + ends.start.x), y: Y(box.y + ends.start.y) };
      const end = { x: X(box.x + ends.end.x), y: Y(box.y + ends.end.y) };
      shapes.push(
        oneDimensional(id, begin, end, [], {
          color: data.line.color,
          dashed: data.line.style === "dashed",
          weight: data.line.weight,
          begin: data.line.startMark ?? "none",
          end: data.line.endMark ?? "none",
          extra: common(node),
          text: data.label,
        }),
      );
      continue;
    }

    const turn = data.kind === "block" ? (data.rotation ?? 0) : 0;
    const sideways = turn === 90 || turn === 270;
    // Visio keeps a turned shape's unturned size and turns it about its middle.
    const w = (sideways ? box.height : box.width) / SCALE;
    const h = (sideways ? box.width : box.height) / SCALE;
    const pin = { x: X(box.x + box.width / 2), y: Y(box.y + box.height / 2) };
    const place = [
      cell("PinX", pin.x),
      cell("PinY", pin.y),
      cell("Width", w),
      cell("Height", h),
      cell("LocPinX", w / 2, { f: "Width*0.5" }),
      cell("LocPinY", h / 2, { f: "Height*0.5" }),
      cell("Angle", (-turn * Math.PI) / 180),
    ].join("");

    if (data.kind === "text") {
      const lines = data.legend
        ? [data.label, ...diagram.legend.filter((entry) => data.legend === "all" || nodes.some((other) => other.data.colorKey === entry.key)).map((entry) => `■ ${entry.label}`)]
        : [data.label];
      shapes.push(
        `<Shape ID="${id}" Type="Shape" LineStyle="0" FillStyle="0" TextStyle="0">${place}${cell("FillPattern", 0)}${cell("LinePattern", 0)}${cell("VerticalAlign", 1)}${common(node)}` +
          `${characterXml({ size: data.fontSize ?? 14, bold: data.bold })}${paragraphXml(data.align ?? "left")}${shapeDataXml(details)}${geometryXml([RECT], w, h)}${textXml(lines.filter(Boolean).join("\n"))}</Shape>`,
      );
      continue;
    }

    const category = data.colorKey ? legend.get(data.colorKey) : undefined;
    const fill = hex(category?.color);
    const look = [
      cell("FillForegnd", fill ?? "#FFFFFF"),
      cell("FillPattern", 1),
      ...(hex(data.outlineColor) ? [cell("LineColor", hex(data.outlineColor)!)] : []),
      cell("LinePattern", data.outlineStyle === "dashed" ? 2 : 1),
    ];
    const rows: [string, string | undefined][] = [["Category", category?.label], ...details, ...fields];

    if (data.kind === "container") {
      shapes.push(
        `<Shape ID="${id}" Type="Shape" LineStyle="0" FillStyle="0" TextStyle="0">${place}${look.join("")}${cell("FillForegndTrans", 0.85)}${cell("VerticalAlign", 0)}${common(node)}` +
          `${characterXml({ size: 13, bold: true })}${paragraphXml("left")}<Section N="User"><Row N="msvStructureType">${cell("Value", "Container", { u: "STR" })}</Row></Section>` +
          `${shapeDataXml(rows)}${hyperlinksXml(data.link ? [{ description: "Link", address: data.link }] : [])}${geometryXml([RECT], w, h)}${textXml(data.label)}</Shape>`,
      );
      continue;
    }

    const shape = data.shape ?? "process";
    const rounding = shape === "terminal" ? cell("Rounding", Math.min(w, h) / 2, { f: "MIN(Width,Height)*0.5" }) : shape === "process" ? cell("Rounding", 6 / SCALE) : "";
    const internal = data.detail?.nodes.length ? pageOf(node.id) : undefined;
    const links = [
      ...(data.link ? [{ description: "Link", address: data.link }] : []),
      ...(internal ? [{ description: "Internal design", page: internal }] : []),
    ];
    const align = labelPlaceInfo(data.labelPlace);
    const label = diagram.showTechnology !== false && data.technology ? `${data.label}\n${data.technology}` : data.label;
    shapes.push(
      `<Shape ID="${id}" Type="Shape" LineStyle="0" FillStyle="0" TextStyle="0">${place}${look.join("")}${rounding}${textBlockXml(data, box, w, h, label.split("\n").length)}${common(node)}` +
        `${characterXml({ size: data.fontSize, color: data.textColor, bold: data.bold, italic: data.italic })}${paragraphXml(TEXT_ACROSS[align.outside ? OPPOSITE[align.x] : align.x])}` +
        `<Section N="User"><Row N="BBShape">${cell("Value", shape, { u: "STR" })}</Row></Section>${shapeDataXml(rows)}${hyperlinksXml(links)}` +
        `${geometryXml(shapeGeometry(shape), w, h)}${textXml(label)}</Shape>`,
    );
  }

  // Connections: dynamic connectors glued to both shapes.
  const connects: string[] = [];
  for (const edge of edges) {
    const from = boxes.get(edge.source);
    const to = boxes.get(edge.target);
    const fromId = ids.get(edge.source);
    const toId = ids.get(edge.target);
    if (!from || !to || fromId === undefined || toId === undefined) continue;
    const id = edgeIds.get(edge.id)!;
    const suggested = !edge.sourceSide || !edge.targetSide ? suggestConnectionSides(nodes, edge.source, edge.target) : undefined;
    const sourceSide = edge.sourceSide ?? suggested!.sourceSide;
    const targetSide = edge.targetSide ?? suggested!.targetSide;
    const beginPx = sidePoint(from, sourceSide, edge.sourceAt);
    const endPx = sidePoint(to, targetSide, edge.targetAt);
    const corners = (edge.shape ?? "step") === "step" ? stepPoints(beginPx, sourceSide, endPx, targetSide) : [];
    const marks = lineEnds(edge);
    shapes.push(
      oneDimensional(id, { x: X(beginPx.x), y: Y(beginPx.y) }, { x: X(endPx.x), y: Y(endPx.y) }, corners.map((point) => ({ x: X(point.x), y: Y(point.y) })), {
        color: edge.color,
        dashed: edge.style === "dashed",
        weight: edge.weight,
        begin: marks.start,
        end: marks.end,
        route: edge.shape ?? "step",
        glue: { begin: fromId, end: toId },
        text: edge.label ?? "",
        data: [
          ["Protocol", edge.protocol],
          ["Description", edge.description],
        ],
      }),
    );
    connects.push(
      `<Connect FromSheet="${id}" FromCell="BeginX" FromPart="9" ToSheet="${fromId}" ToCell="PinX" ToPart="3"/>`,
      `<Connect FromSheet="${id}" FromCell="EndX" FromPart="12" ToSheet="${toId}" ToCell="PinX" ToPart="3"/>`,
    );
  }

  const xml = `${XML_HEAD}<PageContents ${NS} xml:space="preserve"><Shapes>${shapes.join("")}</Shapes>${connects.length ? `<Connects>${connects.join("")}</Connects>` : ""}</PageContents>`;
  return { name: source.name, width, height, xml };
}

/**
 * A line as Visio's 1-D shapes are written: its begin and end on the page, and its geometry measured from the
 * begin (Width and Height are end less begin, so they may be negative). Glued ends follow the shapes they're on.
 */
function oneDimensional(
  id: number,
  begin: Position,
  end: Position,
  corners: Position[],
  options: {
    color?: string;
    dashed?: boolean;
    weight?: ConnectionWeight;
    begin: LineEndMark;
    end: LineEndMark;
    route?: "step" | "curved" | "straight";
    glue?: { begin: number; end: number };
    text: string;
    extra?: string;
    data?: [string, string | undefined][];
  },
): string {
  const dx = end.x - begin.x;
  const dy = end.y - begin.y;
  const glue = options.glue;
  const cells = [
    cell("PinX", (begin.x + end.x) / 2, { f: "(BeginX+EndX)/2" }),
    cell("PinY", (begin.y + end.y) / 2, { f: "(BeginY+EndY)/2" }),
    cell("Width", dx, { f: "EndX-BeginX" }),
    cell("Height", dy, { f: "EndY-BeginY" }),
    cell("LocPinX", dx / 2, { f: "Width*0.5" }),
    cell("LocPinY", dy / 2, { f: "Height*0.5" }),
    cell("BeginX", begin.x, glue ? { f: "_WALKGLUE(BegTrigger,EndTrigger,WalkPreference)" } : {}),
    cell("BeginY", begin.y, glue ? { f: "_WALKGLUE(BegTrigger,EndTrigger,WalkPreference)" } : {}),
    cell("EndX", end.x, glue ? { f: "_WALKGLUE(EndTrigger,BegTrigger,WalkPreference)" } : {}),
    cell("EndY", end.y, glue ? { f: "_WALKGLUE(EndTrigger,BegTrigger,WalkPreference)" } : {}),
    ...(glue
      ? [
          cell("BegTrigger", 2, { f: `_XFTRIGGER(Sheet.${glue.begin}!EventXFMod)` }),
          cell("EndTrigger", 2, { f: `_XFTRIGGER(Sheet.${glue.end}!EventXFMod)` }),
          // Routable: Visio re-routes it round shapes, in right angles, straight or curved as chosen.
          cell("ObjType", 2),
          cell("ShapeRouteStyle", options.route === "straight" ? 2 : 1),
          cell("ConLineRouteExt", options.route === "curved" ? 2 : 1),
        ]
      : []),
    ...(hex(options.color) ? [cell("LineColor", hex(options.color)!)] : []),
    cell("LinePattern", options.dashed ? 2 : 1),
    cell("LineWeight", LINE_WEIGHT[options.weight ?? "normal"], { u: "IN" }),
    cell("BeginArrow", LINE_END_NUMBER[options.begin]),
    cell("EndArrow", LINE_END_NUMBER[options.end]),
    cell("FillPattern", 0),
    options.extra ?? "",
  ].join("");
  const points = [...corners, end];
  const rows = [
    `<Row T="MoveTo" IX="1">${cell("X", 0)}${cell("Y", 0)}</Row>`,
    ...points.map((point, index) => `<Row T="LineTo" IX="${index + 2}">${cell("X", point.x - begin.x)}${cell("Y", point.y - begin.y)}</Row>`),
  ].join("");
  return (
    `<Shape ID="${id}" Type="Shape" LineStyle="0" FillStyle="0" TextStyle="0">${cells}${characterXml({ size: 11 })}${shapeDataXml(options.data ?? [])}` +
    `<Section N="Geometry" IX="0">${cell("NoFill", 1)}${cell("NoLine", 0)}${cell("NoShow", 0)}${rows}</Section>${textXml(options.text)}</Shape>`
  );
}

// ─── Package ─────────────────────────────────────────────────────────────────────────────────────────────────

const DOCUMENT = `${XML_HEAD}<VisioDocument ${NS} xml:space="preserve"><DocumentSettings TopPage="0" DefaultTextStyle="0" DefaultLineStyle="0" DefaultFillStyle="0" DefaultGuideStyle="0"><GlueSettings>9</GlueSettings><SnapSettings>65847</SnapSettings><SnapExtensions>34</SnapExtensions><DynamicGridEnabled>1</DynamicGridEnabled><ProtectStyles>0</ProtectStyles><ProtectShapes>0</ProtectShapes><ProtectMasters>0</ProtectMasters><ProtectBkgnds>0</ProtectBkgnds></DocumentSettings><Colors><ColorEntry IX="0" RGB="#000000"/><ColorEntry IX="1" RGB="#FFFFFF"/></Colors><StyleSheets><StyleSheet ID="0" NameU="No Style" IsCustomNameU="1" Name="No Style" IsCustomName="1">${[
  cell("EnableLineProps", 1),
  cell("EnableFillProps", 1),
  cell("EnableTextProps", 1),
  cell("HideForApply", 0),
  cell("LineWeight", LINE_WEIGHT.normal, { u: "IN" }),
  cell("LineColor", "#000000"),
  cell("LinePattern", 1),
  cell("Rounding", 0),
  cell("BeginArrow", 0),
  cell("EndArrow", 0),
  cell("BeginArrowSize", 2),
  cell("EndArrowSize", 2),
  cell("LineCap", 0),
  cell("FillForegnd", "#FFFFFF"),
  cell("FillBkgnd", "#000000"),
  cell("FillPattern", 1),
  cell("ShdwPattern", 0),
  cell("LeftMargin", 0.0556, { u: "PT" }),
  cell("RightMargin", 0.0556, { u: "PT" }),
  cell("TopMargin", 0.0556, { u: "PT" }),
  cell("BottomMargin", 0.0556, { u: "PT" }),
  cell("VerticalAlign", 1),
].join("")}<Section N="Character"><Row IX="0">${cell("Size", 12 / SCALE, { u: "PT" })}${cell("Color", "#000000")}${cell("Style", 0)}</Row></Section><Section N="Paragraph"><Row IX="0">${cell("HorzAlign", 1)}</Row></Section></StyleSheet></StyleSheets></VisioDocument>`;

const REL = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`;
const RELS = (items: string[]) => `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join("")}</Relationships>`;

function layerSection(diagram: Diagram): string {
  const layers = diagram.layers ?? [];
  if (!layers.length) return "";
  return `<Section N="Layer">${layers
    .map(
      (layer, index) =>
        `<Row IX="${index}">${cell("Name", layer.name)}${cell("NameUniv", layer.name)}${cell("Visible", layer.hidden ? 0 : 1)}${cell("Print", layer.hidden ? 0 : 1)}${cell("Active", 0)}${cell("Lock", layer.locked ? 1 : 0)}${cell("Snap", 1)}${cell("Glue", 1)}${cell("Color", 255)}${cell("Status", 0)}${cell("ColorTrans", 0)}</Row>`,
    )
    .join("")}</Section>`;
}

/** Page names as Visio needs them: unique, without the characters it refuses in a name. */
function pageNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const base = (raw.replace(/[\\/:*?"<>|[\]]/g, " ").replace(/\s+/g, " ").trim() || "Page").slice(0, 60);
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} (${i})`;
    used.add(name.toLowerCase());
    return name;
  });
}

export function buildVsdx(diagram: Diagram, now = new Date()): VisioExport {
  const skipped: string[] = [];
  const sources: PageSource[] = [];
  /** Which page each internal design is on, by its component's id. */
  const internalIndex = new Map<string, number>();
  for (const section of diagram.sections) {
    if (section.kind === "sequence" || section.sequence) {
      skipped.push(section.name);
      continue;
    }
    sources.push({ name: section.name, nodes: section.nodes, edges: section.edges ?? [] });
    for (const node of section.nodes) {
      if (node.data.kind !== "block" || !node.data.detail?.nodes.length) continue;
      internalIndex.set(node.id, sources.length);
      sources.push({ name: `${section.name} - ${node.data.label} (internal)`, nodes: node.data.detail.nodes, edges: node.data.detail.edges ?? [] });
    }
  }
  if (!sources.length) throw new Error("There's nothing to write to Visio: sequence tabs can't be exported as a Visio drawing.");

  const names = pageNames(sources.map((source) => source.name));
  const pageOf = (componentId: string) => {
    const index = internalIndex.get(componentId);
    return index === undefined ? undefined : names[index];
  };
  const pages = sources.map((source, index) => buildPage(diagram, { ...source, name: names[index] }, pageOf));

  const pagesXml = `${XML_HEAD}<Pages ${NS} xml:space="preserve">${pages
    .map(
      (page, index) =>
        `<Page ID="${index}" NameU="${xmlText(page.name)}" Name="${xmlText(page.name)}"><PageSheet LineStyle="0" FillStyle="0" TextStyle="0">${cell("PageWidth", page.width, { u: "IN" })}${cell("PageHeight", page.height, { u: "IN" })}${cell("PageScale", 1, { u: "IN_F" })}${cell("DrawingScale", 1, { u: "IN_F" })}${cell("DrawingSizeType", 3)}${cell("DrawingScaleType", 0)}${cell("PrintPageOrientation", page.width >= page.height ? 2 : 1)}${layerSection(diagram)}</PageSheet><Rel r:id="rId${index + 1}"/></Page>`,
    )
    .join("")}</Pages>`;

  const iso = now.toISOString().replace(/\.\d+Z$/, "Z");
  const title = xmlText(diagram.name || "Diagram");
  const core = `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${title}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>`;
  const app = `${XML_HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Building Block</Application><Template></Template></Properties>`;

  const contentTypes = `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/visio/document.xml" ContentType="application/vnd.ms-visio.drawing.main+xml"/><Override PartName="/visio/pages/pages.xml" ContentType="application/vnd.ms-visio.pages+xml"/>${pages
    .map((_, index) => `<Override PartName="/visio/pages/page${index + 1}.xml" ContentType="application/vnd.ms-visio.page+xml"/>`)
    .join("")}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;

  const encoder = new TextEncoder();
  const file = (name: string, text: string) => ({ name, data: encoder.encode(text) });
  const entries = [
    file("[Content_Types].xml", contentTypes),
    file(
      "_rels/.rels",
      RELS([
        REL("rId1", "http://schemas.microsoft.com/visio/2010/relationships/document", "visio/document.xml"),
        REL("rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"),
        REL("rId3", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties", "docProps/app.xml"),
      ]),
    ),
    file("docProps/core.xml", core),
    file("docProps/app.xml", app),
    file("visio/document.xml", DOCUMENT),
    file("visio/_rels/document.xml.rels", RELS([REL("rId1", "http://schemas.microsoft.com/visio/2010/relationships/pages", "pages/pages.xml")])),
    file("visio/pages/pages.xml", pagesXml),
    file("visio/pages/_rels/pages.xml.rels", RELS(pages.map((_, index) => REL(`rId${index + 1}`, "http://schemas.microsoft.com/visio/2010/relationships/page", `page${index + 1}.xml`)))),
    ...pages.map((page, index) => file(`visio/pages/page${index + 1}.xml`, page.xml)),
  ];
  return { bytes: createZip(entries, now), skipped };
}
