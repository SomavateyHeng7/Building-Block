import { LABEL_GAP, LABEL_PLACES, labelPlaceInfo, placeLabelAt } from "../layout/labelPlace";
import { createId } from "../factory";
import { ImportError } from "./importMermaid";
import { containerInsets, growContainerToFit, suggestConnectionSides } from "../layout/layout";
import { freeLineBox } from "../freeLine";
import { shapeInfo } from "../shapes";
import { builtInDetail, tidyFieldName, MAX_FIELDS, MAX_FIELD_VALUE } from "../features/fields";
import { MAX_LAYERS, MAX_LAYER_NAME } from "../features/layers";
import { IMPORTED_CATEGORY } from "./importDrawio";
import { findAll, parseXml, type XmlElement } from "./xml";
import { zipReader } from "./zip";
import { parseVisioTheme, themeFill, type VisioTheme } from "./visioTheme";
import type { BlockTextStyle, BlockShape, DiagramEdge, LineEndMark, DiagramNode, DiagramSection, Layer, LegendEntry, NodeDetails, Position, ShapeRotation } from "../types";

/**
 * Reads a Visio drawing (.vsdx, .vsdm) into architecture tabs, one per foreground page. A .vsdx is a zip of XML
 * parts: each page lists its shapes (with cells such as PinX and Width, in inches, y measured up from the page's
 * foot) and which connector is glued to which shape; masters (stencil shapes) give what a shape doesn't set itself.
 *
 * Shapes become components (their master's name picks the shape: Decision, Database, Cloud…), Visio containers and
 * swimlanes become containers (holding the shapes inside them), glued connectors become connections, other lines
 * become free lines, and text-only shapes become text boxes. Fill colours become legend categories, as for draw.io;
 * Shape Data becomes the diagram's own fields (or Owner, Description… when named so), layers become layers, and a
 * shape locked against moving is locked. Groups with one name are one component; groups of named shapes are opened.
 */

export interface VisioImport {
  sections: DiagramSection[];
  legend: LegendEntry[];
  layers: Layer[];
  fields: string[];
  fixes: string[];
}

/** Canvas pixels per Visio inch (a CSS inch), so a stencil's 1 × 0.75 in box is 96 × 72. */
const SCALE = 96;
const MAX_GROUP_DEPTH = 20;

type Cells = Map<string, string>;

interface Sheet {
  id: string;
  type: string;
  cells: Cells;
  text: string;
  /** Shape Data rows: label → value. */
  data: [string, string][];
  /** The User section's rows: name → value (msvStructureType says a container). */
  user: Map<string, string>;
  /** The first paragraph's alignment (HorzAlign), when the shape or its master sets one. */
  horzAlign?: string;
  masterName: string;
  masterTitle: string;
  children: Sheet[];
}

/**
 * A sheet's own cells. A value Visio takes from the drawing's theme reads "Themed": kept as that, so it wins over
 * what's below it, and read as no number and no colour (a themed fill is worked out from the theme; see `visioTheme`).
 */
function cellsOf(element: XmlElement): Cells {
  const cells = new Map<string, string>();
  for (const child of element.children) if (child.name === "Cell" && child.attributes.N && child.attributes.V !== undefined) cells.set(child.attributes.N, child.attributes.V);
  return cells;
}

/**
 * The document's stylesheets, each resolved through the styles it's based on: a shape takes from its line, fill
 * and text style what neither it nor its master sets (a "None" style is what makes a plain text box).
 */
type Styles = (id: string | undefined) => Cells;

function stylesOf(document: XmlElement | null): Styles {
  const sheets = new Map<string, XmlElement>();
  for (const sheet of document ? findAll(document, "StyleSheet") : []) if (sheet.attributes.ID) sheets.set(sheet.attributes.ID, sheet);
  const resolved = new Map<string, Cells>();
  const resolve = (id: string | undefined, seen: Set<string>): Cells => {
    if (id === undefined || !sheets.has(id) || seen.has(id)) return new Map();
    const known = resolved.get(id);
    if (known) return known;
    seen.add(id);
    const sheet = sheets.get(id)!;
    const cells = new Map<string, string>();
    for (const parent of new Set([sheet.attributes.TextStyle, sheet.attributes.FillStyle, sheet.attributes.LineStyle])) {
      for (const [name, value] of resolve(parent, seen)) cells.set(name, value);
    }
    for (const [name, value] of cellsOf(sheet)) cells.set(name, value);
    resolved.set(id, cells);
    return cells;
  };
  return (id) => resolve(id, new Set());
}

/** What a shape's styles give it: text style first, then fill, then line, as their cells rarely overlap. */
function styledCells(styles: Styles, element: XmlElement, base: XmlElement | undefined): Cells {
  const style = (kind: "TextStyle" | "FillStyle" | "LineStyle") => element.attributes[kind] ?? base?.attributes[kind];
  const cells = new Map<string, string>();
  for (const id of new Set([style("TextStyle"), style("FillStyle"), style("LineStyle")])) for (const [name, value] of styles(id)) cells.set(name, value);
  return cells;
}

function textOf(element: XmlElement | undefined): string {
  return (element?.text ?? "").replace(/\u2028|\u2029/g, "\n").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}

function sectionRows(element: XmlElement, name: string): XmlElement[] {
  return element.children.filter((child) => child.name === "Section" && child.attributes.N === name).flatMap((section) => section.children.filter((row) => row.name === "Row" && row.attributes.Del !== "1"));
}

/** A master's shapes, by id: a page shape takes what it doesn't set from its master's. */
interface Master {
  name: string;
  /** As Visio shows it (Name, in the drawing's language), for a shape with no text of its own. */
  title: string;
  shapes: Map<string, XmlElement>;
  first?: XmlElement;
}

/**
 * One shape, with what its master gives where it doesn't set it: cells, text, Shape Data and User rows. Sub-shapes
 * of a group are read the same way (`MasterShape` names their part of the master).
 */
function readSheet(
  element: XmlElement,
  masters: Map<string, Master>,
  styles: Styles,
  inherited: XmlElement | undefined,
  masterName: string,
  masterTitle: string,
  depth: number,
): Sheet {
  const master = element.attributes.Master ? masters.get(element.attributes.Master) : undefined;
  const base = master ? (element.attributes.MasterShape ? master.shapes.get(element.attributes.MasterShape) : master.first) : inherited;
  const name = master?.name ?? masterName;
  const title = master?.title ?? masterTitle;
  const cells = new Map([...styledCells(styles, element, base), ...(base ? cellsOf(base) : []), ...cellsOf(element)]);
  const ownText = element.children.find((child) => child.name === "Text");
  const text = ownText ? textOf(ownText) : textOf(base?.children.find((child) => child.name === "Text"));
  // Shape Data rows by name: the shape's own cells over its master's.
  const rows = new Map<string, { label: string; value: string; type: string; hidden: boolean }>();
  for (const source of [base, element]) {
    if (!source) continue;
    for (const row of sectionRows(source, "Property")) {
      const cells = cellsOf(row);
      const key = row.attributes.N ?? cells.get("Label") ?? "";
      const known = rows.get(key);
      // Visio writes a value never filled in as V="0" F="No Formula": that's empty, not 0.
      const valueCell = row.children.find((child) => child.name === "Cell" && child.attributes.N === "Value");
      const value = valueCell && valueCell.attributes.F !== "No Formula" ? (cells.get("Value") ?? "") : undefined;
      rows.set(key, {
        label: cells.get("Label") || known?.label || row.attributes.N || "",
        value: value ?? known?.value ?? "",
        type: cells.get("Type") ?? known?.type ?? "0",
        // Invisible rows are a stencil's own bookkeeping (ShapeClass, ShapeType…), not data people entered.
        hidden: cells.has("Invisible") ? cells.get("Invisible") === "1" : (known?.hidden ?? false),
      });
    }
  }
  const user = new Map<string, string>();
  for (const source of [base, element]) {
    if (!source) continue;
    for (const row of sectionRows(source, "User")) if (row.attributes.N) user.set(row.attributes.N, cellsOf(row).get("Value") ?? "");
  }
  const horzAlign = [element, base].flatMap((source) => (source ? sectionRows(source, "Paragraph").slice(0, 1) : [])).map((row) => cellsOf(row).get("HorzAlign")).find((value) => value !== undefined);
  const baseChildren = base?.children.find((child) => child.name === "Shapes")?.children ?? [];
  const children =
    depth >= MAX_GROUP_DEPTH
      ? []
      : (element.children.find((child) => child.name === "Shapes")?.children ?? [])
          .filter((child) => child.name === "Shape")
          .map((child) => {
            const partOf = child.attributes.MasterShape ? master?.shapes.get(child.attributes.MasterShape) : baseChildren.find((part) => part.attributes.ID === child.attributes.ID);
            return readSheet(child, masters, styles, partOf, name, title, depth + 1);
          });
  return {
    id: element.attributes.ID ?? "",
    type: element.attributes.Type ?? base?.attributes.Type ?? "Shape",
    cells,
    text,
    data: [...rows.values()]
      .filter((row) => row.label && !row.hidden && row.value.trim())
      // A Boolean (type 3) is stored as 0 or 1; Visio shows it as FALSE or TRUE.
      .map((row): [string, string] => [row.label, row.type === "3" ? (Number(row.value) ? "TRUE" : "FALSE") : row.value]),
    user,
    horzAlign,
    masterName: name,
    masterTitle: title,
    children,
  };
}

const num = (cells: Cells, name: string, fallback = 0) => {
  const value = Number(cells.get(name));
  return Number.isFinite(value) ? value : fallback;
};

/** The flowchart and basic shapes here, by the master names Visio's stencils use. */
const MASTER_SHAPES: [RegExp, BlockShape][] = [
  [/decision|rhombus|diamond/i, "decision"],
  [/start\s*\/\s*end|terminator|^(start|end|begin|stop)$/i, "terminal"],
  [/predefined process|subprocess|sub-process/i, "subprocess"],
  [/database|stored data|direct data|cylinder|data store/i, "database"],
  [/multiple documents|document/i, "document"],
  [/^data$|parallelogram|^(manual )?input$|^output$|input\s*\/\s*output/i, "data"],
  [/circle|ellipse|oval/i, "ellipse"],
  [/triangle/i, "triangle"],
  [/hexagon|preparation/i, "hexagon"],
  [/\bstar\b/i, "star"],
  [/arrow/i, "arrow"],
  [/callout/i, "callout"],
  [/cloud/i, "cloud"],
  [/^note$|sticky note|annotation/i, "note"],
];

const OWN_SHAPES = new Set<BlockShape>(["process", "terminal", "decision", "data", "document", "database", "subprocess", "ellipse", "triangle", "hexagon", "star", "arrow", "callout", "cloud", "note"]);

function shapeFor(sheet: Sheet): BlockShape | undefined {
  // Written by Building Block's own Visio export, which draws its shapes without a stencil.
  const own = sheet.user.get("BBShape") as BlockShape | undefined;
  if (own && OWN_SHAPES.has(own)) return own;
  const name = sheet.masterName.replace(/\.\d+$/, "");
  for (const [pattern, shape] of MASTER_SHAPES) if (pattern.test(name)) return shape;
  return undefined;
}

/** Master names that only say what a shape looks like: a shape with no text and one of these stays "Untitled". */
const PLAIN_MASTER =
  /^(rectangle|rounded rectangle|square|circle|ellipse|oval|triangle|right triangle|pentagon|hexagon|heptagon|octagon|diamond|rhombus|parallelogram|trapezoid|\d+-point star|star|cross|process|decision|data|document|multiple documents|terminator|start\/end|predefined process|subprocess|database|stored data|direct data|preparation|manual input|manual operation|off-page reference|on-page reference|connector|dynamic connector|line|arrow|text|box|shape|sheet|cloud|note|annotation|callout|cylinder|cube|can)$/i;

/** A name for a shape with no text: its master's, when that says what it is (Server, Firewall, User…). */
function masterLabel(sheet: Sheet): string | undefined {
  const title = sheet.masterTitle.replace(/\.\d+$/, "").trim();
  if (!title || title.length > 40 || /^[\d\s.]+$/.test(title) || /^[a-z]+\.[a-z]/i.test(title) || PLAIN_MASTER.test(title)) return undefined;
  return title;
}

/** Visio's own colour numbers, for files that still use them. */
const VISIO_COLORS = [
  "#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff", "#00ffff",
  "#800000", "#008000", "#000080", "#808000", "#800080", "#008080", "#c0c0c0", "#e6e6e6",
  "#cdcdcd", "#b3b3b3", "#9a9a9a", "#808080", "#666666", "#4d4d4d", "#333333", "#1a1a1a",
];

/**
 * Visio's line ends (BeginArrow, EndArrow: 0–45) as the marks here, following draw.io's Visio import. Visio's many
 * sizes and notches of arrow come in as the nearest of a filled arrow, an open one or a hollow triangle.
 */
const VISIO_LINE_ENDS: Record<number, LineEndMark> = {
  0: "none",
  1: "open", 3: "open", 7: "open", 9: "open", 12: "open", 43: "open", 44: "open", 45: "open",
  2: "arrow", 4: "arrow", 5: "arrow", 6: "arrow", 8: "arrow", 13: "arrow", 39: "arrow",
  14: "hollow", 15: "hollow", 16: "hollow", 17: "hollow", 18: "hollow", 19: "hollow", 40: "hollow",
  10: "circle", 20: "circle", 31: "circle", 32: "circle", 33: "circle", 34: "circle", 35: "circle", 36: "circle", 37: "circle", 38: "circle", 41: "circle", 42: "circle",
  11: "diamond", 21: "diamond-open", 22: "diamond-open",
  23: "one", 24: "one", 25: "only-one", 26: "only-one", 27: "many", 28: "one-many", 29: "zero-many", 30: "zero-one",
};

/** A line's mark at one end; an end number Visio doesn't have is a plain arrow. */
function lineEndOf(cells: Cells, name: "BeginArrow" | "EndArrow"): LineEndMark {
  const value = Math.round(num(cells, name));
  return value > 0 ? (VISIO_LINE_ENDS[value] ?? "arrow") : "none";
}

/** A connection's ends as its fields: plain arrows as `direction` (and `arrowhead`), other marks as marks. */
function connectionEnds(start: LineEndMark, end: LineEndMark): Pick<DiagramEdge, "direction" | "arrowhead" | "startMark" | "endMark"> {
  const plain = (mark: LineEndMark) => mark === "none" || mark === "arrow" || mark === "open";
  // An arrow only at the start can't be said with `direction`: the caller turns such a line round first.
  if (plain(start) && plain(end) && !(start !== "none" && end === "none") && (start === "none" || start === end)) {
    const head = end !== "none" ? end : start;
    return {
      ...(start !== "none" && end !== "none" ? { direction: "both" as const } : end === "none" ? { direction: "none" as const } : {}),
      ...(head === "open" ? { arrowhead: "open" as const } : {}),
    };
  }
  return { startMark: start, endMark: end };
}

function hexColor(value: string | undefined): string | undefined {
  const color = value?.trim().toLowerCase();
  if (!color) return undefined;
  if (/^#[0-9a-f]{6}$/.test(color)) return color;
  if (/^#[0-9a-f]{3}$/.test(color)) return `#${[...color.slice(1)].map((digit) => digit + digit).join("")}`;
  const rgb = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(color);
  if (rgb) return `#${rgb.slice(1).map((part) => Math.min(255, Number(part)).toString(16).padStart(2, "0")).join("")}`;
  return /^\d+$/.test(color) ? VISIO_COLORS[Number(color)] : undefined;
}

const isOneDimensional = (sheet: Sheet) => sheet.cells.has("BeginX") && sheet.cells.has("EndX");
const isContainerSheet = (sheet: Sheet) =>
  /container|swimlane|phase|cross-functional/i.test(sheet.masterName) || /container|list/i.test(sheet.user.get("msvStructureType") ?? "");
const isTextOnly = (sheet: Sheet) =>
  /^text$/i.test(sheet.masterName) || (!sheet.masterName && num(sheet.cells, "FillPattern", 1) === 0 && num(sheet.cells, "LinePattern", 1) === 0);

interface Placed {
  sheet: Sheet;
  /** On the page, in canvas pixels, y down. */
  box: { x: number; y: number; width: number; height: number };
  /** The corner of the group it's in, in inches: a line's begin and end are measured from it. */
  origin?: Position;
}

/**
 * Where a shape is on the page, in canvas pixels with y going down: its pin, less the pin's place in it, offset by
 * the group it's in (whose own corner is its children's origin). Width and height are as drawn before any turn.
 */
function boxOf(sheet: Sheet, origin: Position, pageHeight: number) {
  const width = Math.abs(num(sheet.cells, "Width", 1));
  const height = Math.abs(num(sheet.cells, "Height", 0.75));
  const left = origin.x + num(sheet.cells, "PinX") - num(sheet.cells, "LocPinX", width / 2);
  const bottom = origin.y + num(sheet.cells, "PinY") - num(sheet.cells, "LocPinY", height / 2);
  return { x: left * SCALE, y: (pageHeight - bottom - height) * SCALE, width: width * SCALE, height: height * SCALE, left, bottom };
}

/** A quarter turn, from Visio's Angle (radians, anticlockwise), as here (clockwise). */
function quarterTurn(sheet: Sheet): 0 | ShapeRotation {
  const degrees = Math.round((-num(sheet.cells, "Angle") * 180) / Math.PI / 90) * 90;
  return ((((degrees % 360) + 360) % 360) as 0 | ShapeRotation);
}

/**
 * Where a shape's text block puts its text, as a name's place here. Beside the shape (network stencils put theirs
 * below) from the block's middle; inside it, from the text's alignment. The exact offset inside is read only from
 * this app's own files: other files' masters often give a block that no longer matches a resized shape.
 */
function labelPlacement(sheet: Sheet, turn: 0 | ShapeRotation): Pick<BlockTextStyle, "labelPlace" | "labelOffset"> {
  const { cells } = sheet;
  const own = sheet.user.has("BBShape");
  const w = Math.abs(num(cells, "Width", 1));
  const h = Math.abs(num(cells, "Height", 0.75));
  const tw = Math.abs(num(cells, "TxtWidth", w));
  const th = Math.abs(num(cells, "TxtHeight", h));
  // The block's middle from the shape's, in the shape's own axes, then as drawn (y down, in pixels).
  const x = num(cells, "TxtPinX", w / 2) - num(cells, "TxtLocPinX", tw / 2) + tw / 2 - w / 2;
  const y = num(cells, "TxtPinY", h / 2) - num(cells, "TxtLocPinY", th / 2) + th / 2 - h / 2;
  const angle = (turn * Math.PI) / 180;
  const sideways = turn === 90 || turn === 270;
  const box = { width: (sideways ? h : w) * SCALE, height: (sideways ? w : h) * SCALE };
  const off = { x: (x * Math.cos(angle) + y * Math.sin(angle)) * SCALE, y: (x * Math.sin(angle) - y * Math.cos(angle)) * SCALE };
  const centre = { x: box.width / 2 + off.x, y: box.height / 2 + off.y };
  const beside = placeLabelAt(centre, box, { width: tw * SCALE, height: th * SCALE }, { snap: LABEL_GAP + 2 });
  let found: Pick<BlockTextStyle, "labelPlace" | "labelOffset">;
  if (labelPlaceInfo(beside.labelPlace).outside) {
    found = own ? placeLabelAt(centre, box, { width: tw * SCALE, height: th * SCALE }, { snap: 1 }) : beside;
  } else {
    // A turned shape's text turns with it in Visio, so its top isn't the top here.
    const upright = own || !turn;
    const across = { "0": "start", "2": "end" }[upright ? (sheet.horzAlign ?? "") : ""] ?? "middle";
    const down = { "0": "start", "2": "end" }[upright ? (cells.get("VerticalAlign") ?? "") : ""] ?? "middle";
    const place = LABEL_PLACES.find((candidate) => !candidate.outside && candidate.x === across && candidate.y === down)!.value;
    const offset = { x: Math.round(off.x), y: Math.round(off.y) };
    found = { labelPlace: place === "center" ? undefined : place, labelOffset: own && (offset.x || offset.y) ? offset : undefined };
  }
  return { ...(found.labelPlace ? { labelPlace: found.labelPlace } : {}), ...(found.labelOffset ? { labelOffset: found.labelOffset } : {}) };
}

async function readXml(zip: ReturnType<typeof zipReader>, name: string): Promise<XmlElement | null> {
  const text = await zip.read(name);
  if (text === null) return null;
  try {
    // A text field (a date, page number or Shape Data value) shows its value in place, so it's kept as plain text.
    return parseXml(text.replace(/<fld\b[^>]*\/>/g, "").replace(/<fld\b[^>]*>([^<]*)<\/fld>/g, "$1"));
  } catch {
    throw new ImportError(`That Visio file is damaged: ${name.split("/").pop()} can't be read.`);
  }
}

/** A part's relationships: id → the file it points at, relative to `folder`. */
async function relationships(zip: ReturnType<typeof zipReader>, folder: string, file: string): Promise<Map<string, string>> {
  const rels = await readXml(zip, `${folder}/_rels/${file}.rels`);
  const map = new Map<string, string>();
  for (const rel of rels ? findAll({ name: "#", attributes: {}, children: [rels], text: "" }, "Relationship") : []) {
    if (rel.attributes.Id && rel.attributes.Target && rel.attributes.TargetMode !== "External") map.set(rel.attributes.Id, partPath(folder, rel.attributes.Target));
  }
  return map;
}

/** A relationship's target as a path in the zip: absolute ("/visio/…") or relative to `folder` ("../…", "./…"). */
function partPath(folder: string, target: string): string {
  const parts = target.startsWith("/") ? [] : folder.split("/");
  let decoded = target;
  try {
    decoded = decodeURI(target);
  } catch {
    // A stray "%" isn't an escape: the target is used as written.
  }
  for (const part of decoded.replace(/\\/g, "/").split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

const relId = (element: XmlElement) => element.children.find((child) => child.name === "Rel")?.attributes["r:id"];

/** Reads a .vsdx's bytes. `legend` is the open diagram's, so fill colours reuse its imported categories. */
export async function parseVisio(bytes: Uint8Array, legend: LegendEntry[] = []): Promise<VisioImport> {
  const zip = zipReader(bytes);
  if (!zip.names.some((name) => name.startsWith("visio/"))) {
    throw new ImportError("That file isn't a Visio drawing (.vsdx). Older .vsd files need saving as .vsdx from Visio first.");
  }

  const styles = stylesOf(await readXml(zip, "visio/document.xml"));

  // Themes, by the scheme number a page's ThemeIndex names.
  const themes = new Map<number, VisioTheme>();
  const documentRels = await relationships(zip, "visio", "document.xml");
  const themeParts = new Set([...documentRels.values()].filter((part) => /\/theme\/[^/]+\.xml$/i.test(part)));
  for (const name of zip.names) if (/^visio\/theme\/theme\d*\.xml$/i.test(name)) themeParts.add(name);
  for (const part of themeParts) {
    const text = await zip.read(part);
    const theme = text === null ? null : parseVisioTheme(text);
    if (theme && !themes.has(theme.index)) themes.set(theme.index, theme);
  }

  // Masters (stencil shapes), by id.
  const masters = new Map<string, Master>();
  const mastersXml = await readXml(zip, "visio/masters/masters.xml");
  if (mastersXml) {
    const files = await relationships(zip, "visio/masters", "masters.xml");
    for (const master of mastersXml.children.filter((child) => child.name === "Master")) {
      const file = files.get(relId(master) ?? "");
      const contents = file ? await readXml(zip, file) : null;
      const top = contents?.children.find((child) => child.name === "Shapes")?.children.filter((child) => child.name === "Shape") ?? [];
      const shapes = new Map(findAll(contents ?? { name: "#", attributes: {}, children: [], text: "" }, "Shape").map((shape) => [shape.attributes.ID ?? "", shape]));
      const name = master.attributes.NameU ?? master.attributes.Name ?? "";
      masters.set(master.attributes.ID ?? "", { name, title: master.attributes.Name ?? name, shapes, first: top[0] });
    }
  }

  // Pages, in order, with their sheets (size, layers).
  const pagesXml = await readXml(zip, "visio/pages/pages.xml");
  const pageFiles = await relationships(zip, "visio/pages", "pages.xml");
  const pageList = (pagesXml?.children.filter((child) => child.name === "Page") ?? []).filter((page) => page.attributes.Background !== "1");
  const pages: { name: string; file: string; sheet?: XmlElement }[] = pageList.length
    ? pageList.flatMap((page, index) => {
        const file = pageFiles.get(relId(page) ?? "") ?? `visio/pages/page${index + 1}.xml`;
        return [{ name: page.attributes.NameU ?? page.attributes.Name ?? `Page-${index + 1}`, file, sheet: page.children.find((child) => child.name === "PageSheet") }];
      })
    : zip.names
        .filter((name) => /^visio\/pages\/page\d+\.xml$/.test(name))
        .sort((a, b) => Number(/\d+/.exec(a)![0]) - Number(/\d+/.exec(b)![0]))
        .map((file, index) => ({ name: `Page-${index + 1}`, file }));
  if (!pages.length) {
    throw new ImportError(
      masters.size ? "That's a Visio stencil (shapes to drag in), not a drawing. Import a .vsdx drawing instead." : "That Visio file has no pages.",
    );
  }

  const made: LegendEntry[] = [];
  /** The legend category for a fill: one named by the shape's Category data when it has one, else by its colour. */
  const categoryFor = (color: string, name?: string) => {
    const label = name?.trim().slice(0, 60);
    const existing = label
      ? [...legend, ...made].find((entry) => entry.label.toLowerCase() === label.toLowerCase())
      : [...legend.filter((entry) => entry.label.startsWith(IMPORTED_CATEGORY)), ...made].find((entry) => entry.color.toLowerCase() === color);
    if (existing) return existing.key;
    const entry = { key: createId("legend"), label: label || `${IMPORTED_CATEGORY} ${color}`, color };
    made.push(entry);
    return entry.key;
  };
  const layers: Layer[] = [];
  const layerFor = (name: string, visible: boolean, locked: boolean) => {
    const label = name.replace(/\s+/g, " ").trim().slice(0, MAX_LAYER_NAME);
    if (!label) return undefined;
    let layer = layers.find((candidate) => candidate.name.toLowerCase() === label.toLowerCase());
    if (!layer && layers.length < MAX_LAYERS) {
      layer = { id: createId("layer"), name: label, ...(visible ? {} : { hidden: true as const }), ...(locked ? { locked: true as const } : {}) };
      layers.push(layer);
    }
    return layer?.id;
  };
  const fields: string[] = [];
  const counts = { lines: 0, loose: 0, groups: 0, joined: 0, pictures: 0, themed: 0 };

  const sections: DiagramSection[] = [];
  for (const page of pages) {
    const content = await readXml(zip, page.file);
    if (!content) continue;
    const pageCells = page.sheet ? cellsOf(page.sheet) : new Map<string, string>();
    /** A shape's own setting, else its page's (ThemeIndex, VariationColorIndex…); Visio's 65535 means none. */
    const pageOr = (cells: Cells, name: string) => {
      for (const source of [cells, pageCells]) {
        const value = Number(source.get(name));
        if (source.has(name) && Number.isFinite(value) && value !== 65535) return value;
      }
      return 0;
    };
    /** The fill of a shape whose fill colour is "Themed": from its page's theme, or white with none. */
    const themedFill = (cells: Cells): string | undefined => {
      const theme = themes.get(pageOr(cells, "ThemeIndex"));
      if (!theme) return "#ffffff";
      const fill = themeFill(theme, {
        color: num(cells, "QuickStyleFillColor", 100),
        matrix: num(cells, "QuickStyleFillMatrix", 0),
        variantColor: pageOr(cells, "VariationColorIndex"),
        variantStyle: pageOr(cells, "VariationStyleIndex"),
      });
      counts.themed += 1;
      return fill === "none" ? undefined : (fill ?? "#ffffff");
    };
    // The page's layers, by index, as this diagram's (Visio's "Connector" layer, which it adds itself, is left out).
    const pageLayers = page.sheet
      ? sectionRows(page.sheet, "Layer").map((row) => {
          const cells = cellsOf(row);
          const name = cells.get("Name") ?? "";
          return /^connector$/i.test(name) ? undefined : layerFor(name, cells.get("Visible") !== "0", cells.get("Lock") === "1");
        })
      : [];
    const top = content.children.find((child) => child.name === "Shapes")?.children.filter((child) => child.name === "Shape") ?? [];
    const sheets = top.map((shape) => readSheet(shape, masters, styles, undefined, "", "", 0));

    // The page's height turns Visio's y (up from the foot) into the canvas's (down from the top).
    let pageHeight = num(pageCells, "PageHeight", 0);
    if (!pageHeight) {
      pageHeight = Math.max(11, ...sheets.map((sheet) => num(sheet.cells, "PinY") + num(sheet.cells, "Height", 0.75)));
    }

    // Shapes as placed on the page; a group with its own name is one shape, one of named shapes is opened up.
    const placed: Placed[] = [];
    const owner = new Map<string, string>();
    const lines: Placed[] = [];
    const visit = (sheet: Sheet, origin: Position, ownerId: string | undefined) => {
      const box = boxOf(sheet, origin, pageHeight);
      if (ownerId) {
        owner.set(sheet.id, ownerId);
        return;
      }
      if (isOneDimensional(sheet)) {
        lines.push({ sheet, box, origin });
        return;
      }
      // A shape's parts (and what's glued to them) count as it.
      const markParts = (parts: Sheet[]) => {
        for (const part of parts) {
          owner.set(part.id, sheet.id);
          markParts(part.children);
        }
      };
      if (sheet.type === "Group" && sheet.children.length) {
        const named = sheet.children.filter((child) => child.text && !isOneDimensional(child));
        if (!isContainerSheet(sheet) && !sheet.text && named.length > 1) {
          counts.groups += 1;
          for (const child of sheet.children) visit(child, { x: box.left, y: box.bottom }, undefined);
          return;
        }
        // One shape (or a container, whose heading and frame are its parts; what's in it is on the page).
        markParts(sheet.children);
        placed.push({ sheet: { ...sheet, text: sheet.text || named[0]?.text || "" }, box });
        return;
      }
      placed.push({ sheet, box });
    };
    for (const sheet of sheets) visit(sheet, { x: 0, y: 0 }, undefined);

    // What each connector is glued to, at its begin and end.
    const glued = new Map<string, { begin?: string; end?: string }>();
    for (const connect of findAll(content, "Connect")) {
      const from = connect.attributes.FromSheet;
      const to = connect.attributes.ToSheet;
      if (!from || !to) continue;
      const target = owner.get(to) ?? to;
      const entry = glued.get(from) ?? {};
      if (connect.attributes.FromCell === "BeginX") entry.begin = target;
      else if (connect.attributes.FromCell === "EndX") entry.end = target;
      glued.set(from, entry);
    }
    const gluedTo = new Set([...glued.values()].flatMap((ends) => [ends.begin, ends.end]).filter((id): id is string => !!id));

    const ids = new Map<string, string>();
    const nodes: DiagramNode[] = [];
    const containers = placed.filter((item) => isContainerSheet(item.sheet));
    // Smallest first, so a shape goes in the smallest container around it.
    const byArea = [...containers].sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height);
    const containerOf = (item: Placed) =>
      byArea.find(
        (candidate) =>
          candidate !== item &&
          item.box.x >= candidate.box.x - 1 &&
          item.box.y >= candidate.box.y - 1 &&
          item.box.x + item.box.width <= candidate.box.x + candidate.box.width + 1 &&
          item.box.y + item.box.height <= candidate.box.y + candidate.box.height + 1,
      );

    const common = (sheet: Sheet) => {
      const details: NodeDetails = {};
      const values: Record<string, string> = {};
      for (const [label, raw] of sheet.data) {
        // A shape's category names its legend entry (see categoryFor), not a field.
        if (/^category$/i.test(label.trim())) continue;
        const value = raw.slice(0, MAX_FIELD_VALUE);
        const detail = builtInDetail(label);
        if (detail && detail !== "link") details[detail] = value;
        else if (detail === "link" && /^https?:\/\//i.test(value)) details.link = value;
        else if (!detail) {
          const name = tidyFieldName(label);
          if (!name) continue;
          const known = fields.find((field) => field.toLowerCase() === name.toLowerCase());
          if (!known && fields.length >= MAX_FIELDS) continue;
          if (!known) fields.push(name);
          values[known ?? name] = value;
        }
      }
      const memberOf = (sheet.cells.get("LayerMember") ?? "").split(";").map(Number).find((index) => Number.isInteger(index) && pageLayers[index]);
      const layer = memberOf !== undefined ? pageLayers[memberOf] : undefined;
      const locked = sheet.cells.get("LockMoveX") === "1" && sheet.cells.get("LockMoveY") === "1";
      return {
        details: { ...details, ...(Object.keys(values).length ? { fields: values } : {}) },
        extra: { ...(layer ? { layer } : {}), ...(locked ? { locked: true as const } : {}) },
      };
    };

    for (const item of containers) ids.set(item.sheet.id, createId("container"));
    /** Where a shape goes in the container around it (clear of its header), or on the canvas. */
    const placeIn = (item: Placed) => {
      const parent = containerOf(item);
      if (!parent) return { position: { x: Math.round(item.box.x), y: Math.round(item.box.y) } };
      const insets = containerInsets();
      return {
        parentId: ids.get(parent.sheet.id)!,
        position: {
          x: Math.max(insets.left, Math.round(item.box.x - parent.box.x)),
          y: Math.max(insets.top, Math.round(item.box.y - parent.box.y)),
        },
      };
    };
    for (const item of containers) {
      const id = ids.get(item.sheet.id)!;
      const { details, extra } = common(item.sheet);
      const outline = hexColor(item.sheet.cells.get("LineColor"));
      nodes.push({
        id,
        type: "container",
        ...placeIn(item),
        size: { width: Math.max(80, Math.round(item.box.width)), height: Math.max(48, Math.round(item.box.height)) },
        ...extra,
        data: {
          kind: "container",
          label: item.sheet.text.split("\n")[0] || "Untitled Container",
          ...details,
          ...(outline && outline !== "#000000" ? { outlineColor: outline } : {}),
          ...(num(item.sheet.cells, "LinePattern", 1) > 1 ? { outlineStyle: "dashed" as const } : {}),
        },
      });
    }

    for (const item of placed) {
      if (isContainerSheet(item.sheet)) continue;
      const { details, extra } = common(item.sheet);
      const { parentId, position: at } = placeIn(item);
      if (isTextOnly(item.sheet)) {
        if (!item.sheet.text) continue;
        const id = createId("text");
        ids.set(item.sheet.id, id);
        nodes.push({
          id,
          type: "text",
          position: at,
          size: { width: Math.max(40, Math.round(item.box.width)), height: Math.max(24, Math.round(item.box.height)) },
          ...(parentId ? { parentId } : {}),
          ...extra,
          data: { kind: "text", label: item.sheet.text, align: "center" },
        });
        continue;
      }
      // A picture or embedded object can't come across; it's kept as a box only when it's a stand-in for something
      // (named, with Shape Data, or with connectors glued to it), so the drawing's links survive.
      if (item.sheet.type === "Foreign" && !item.sheet.text && !item.sheet.data.length && !gluedTo.has(item.sheet.id)) {
        counts.pictures += 1;
        continue;
      }
      const id = createId("block");
      ids.set(item.sheet.id, id);
      const shape = shapeFor(item.sheet);
      const noFill = num(item.sheet.cells, "FillPattern", 1) === 0;
      const fillCell = item.sheet.cells.get("FillForegnd");
      const fill = noFill ? undefined : fillCell === "Themed" ? themedFill(item.sheet.cells) : (hexColor(fillCell) ?? "#ffffff");
      const categoryName = item.sheet.data.find(([label]) => /^category$/i.test(label.trim()))?.[1];
      // A last line repeating the Technology data is how exports (this app's included) show it under the name.
      const textLines = item.sheet.text.split("\n");
      const shownTechnology = textLines.length > 1 && details.technology && textLines.at(-1)!.trim() === details.technology.trim();
      const text = shownTechnology ? textLines.slice(0, -1).join("\n") : item.sheet.text;
      const turn = quarterTurn(item.sheet);
      const rotation = turn && shape && shapeInfo(shape).path ? turn : undefined;
      const sideways = turn === 90 || turn === 270;
      const size = { width: Math.max(40, Math.round(item.box.width)), height: Math.max(24, Math.round(item.box.height)) };
      const outline = hexColor(item.sheet.cells.get("LineColor"));
      nodes.push({
        id,
        type: "block",
        // Visio keeps a turned shape's unturned size; turned a quarter here, the box swaps its sides about its middle.
        position: sideways ? { x: Math.round(at.x + (size.width - size.height) / 2), y: Math.round(at.y + (size.height - size.width) / 2) } : at,
        size: sideways ? { width: size.height, height: size.width } : size,
        ...(parentId ? { parentId } : {}),
        ...extra,
        data: {
          kind: "block",
          label: text || masterLabel(item.sheet) || (item.sheet.type === "Foreign" ? "Picture" : "Untitled"),
          containerId: parentId ?? null,
          ...details,
          ...(fill ? { colorKey: categoryFor(fill, categoryName) } : {}),
          ...(shape && shape !== "process" ? { shape } : {}),
          ...(rotation ? { rotation } : {}),
          ...labelPlacement(item.sheet, turn),
          ...(outline && outline !== "#000000" ? { outlineColor: outline } : {}),
          ...(num(item.sheet.cells, "LinePattern", 1) > 1 ? { outlineStyle: "dashed" as const } : {}),
        },
      });
    }
    // Innermost containers first, so each grows round contents that already fit.
    let laidOut = nodes;
    const parentOf = new Map(nodes.map((node) => [node.id, node.parentId]));
    const depth = (node: DiagramNode): number => {
      let count = 0;
      for (let at = node.parentId; at && count < MAX_GROUP_DEPTH; at = parentOf.get(at)) count += 1;
      return count;
    };
    for (const container of nodes.filter((node) => node.type === "container").sort((a, b) => depth(b) - depth(a))) {
      laidOut = growContainerToFit(laidOut, container.id);
    }


    const blockIds = new Set(laidOut.filter((node) => node.type !== "text").map((node) => node.id));
    // Where each component and container is on the page (a quarter-turned one with its sides swapped), so a line
    // that only touches a shape, as tools that don't glue (Lucidchart, older Visio) leave them, still joins it.
    const targets = placed.flatMap((item) => {
      const id = ids.get(item.sheet.id);
      if (!id || !blockIds.has(id)) return [];
      const turn = isContainerSheet(item.sheet) ? 0 : quarterTurn(item.sheet);
      const { x, y, width, height } = item.box;
      const box = turn === 90 || turn === 270 ? { x: x + (width - height) / 2, y: y + (height - width) / 2, width: height, height: width } : { x, y, width, height };
      return [{ id, ...box, area: box.width * box.height }];
    });
    targets.sort((a, b) => a.area - b.area);
    const SNAP = 8;
    /** The smallest shape a line's end is on or just beside. */
    const shapeAt = (point: Position) =>
      targets.find((box) => point.x >= box.x - SNAP && point.x <= box.x + box.width + SNAP && point.y >= box.y - SNAP && point.y <= box.y + box.height + SNAP)?.id;

    const edges: DiagramEdge[] = [];
    for (const line of lines) {
      const ends = glued.get(line.sheet.id);
      const { cells } = line.sheet;
      const origin = line.origin ?? { x: 0, y: 0 };
      const start = { x: (origin.x + num(cells, "BeginX")) * SCALE, y: (pageHeight - origin.y - num(cells, "BeginY")) * SCALE };
      const finish = { x: (origin.x + num(cells, "EndX")) * SCALE, y: (pageHeight - origin.y - num(cells, "EndY")) * SCALE };
      let source = ends?.begin ? ids.get(ends.begin) : undefined;
      let target = ends?.end ? ids.get(ends.end) : undefined;
      // An end glued to nothing joins the shape it lies on, if the line then links two different shapes.
      const snappedSource = !ends?.begin ? shapeAt(start) : undefined;
      const snappedTarget = !ends?.end ? shapeAt(finish) : undefined;
      const snapped = !!(snappedSource || snappedTarget) && (source ?? snappedSource) !== (target ?? snappedTarget);
      if (snapped) {
        source ??= snappedSource;
        target ??= snappedTarget;
      }
      const beginMark = lineEndOf(cells, "BeginArrow");
      const endMark = lineEndOf(cells, "EndArrow");
      const color = hexColor(cells.get("LineColor"));
      const dashed = num(cells, "LinePattern", 1) > 1;
      const weight = num(cells, "LineWeight", 0.01);
      const look = {
        ...(color && color !== "#000000" ? { color } : {}),
        ...(dashed ? { style: "dashed" as const } : {}),
        ...(weight >= 0.04 ? { weight: "heavy" as const } : weight >= 0.02 ? { weight: "thick" as const } : {}),
      };
      if (source && target && source !== target && blockIds.has(source) && blockIds.has(target)) {
        let begin = beginMark;
        let end = endMark;
        // A mark only at the start: the line points the other way.
        if (begin !== "none" && end === "none") {
          [source, target] = [target, source];
          [begin, end] = [end, begin];
        }
        const sides = suggestConnectionSides(laidOut, source, target);
        // Visio's Dynamic connector goes in right angles, unless set to curve or go straight.
        const route = num(cells, "ConLineRouteExt", 0);
        const style = num(cells, "ShapeRouteStyle", 0);
        // ObjType 2: routable, which is what a dynamic connector is, with or without a stencil master.
        const dynamic = /dynamic connector|connector/i.test(line.sheet.masterName) || num(cells, "ObjType", 0) === 2;
        const said = (name: string) => line.sheet.data.find(([label]) => label.trim().toLowerCase() === name)?.[1]?.slice(0, MAX_FIELD_VALUE);
        const protocol = said("protocol");
        const description = said("description");
        edges.push({
          id: createId("edge"),
          source,
          target,
          ...sides,
          autoSides: true,
          ...(line.sheet.text ? { label: line.sheet.text.replace(/\n/g, " ") } : {}),
          ...(protocol ? { protocol } : {}),
          ...(description ? { description } : {}),
          ...connectionEnds(begin, end),
          shape: route === 2 ? "curved" : !dynamic || style === 2 ? "straight" : "step",
          ...look,
        });
        if (snapped) counts.joined += 1;
        continue;
      }
      if (ends?.begin || ends?.end) counts.loose += 1;
      // A line not joined at both ends is a free line, from its begin to its end.
      if (Math.hypot(finish.x - start.x, finish.y - start.y) < 4) continue;
      const box = freeLineBox(start, finish);
      counts.lines += 1;
      laidOut.push({
        id: createId("text"),
        type: "text",
        position: box.position,
        size: box.size,
        data: {
          kind: "text",
          label: line.sheet.text,
          line: {
            start: box.start,
            ...(beginMark !== "none" ? { startMark: beginMark } : {}),
            ...(endMark !== "none" ? { endMark } : {}),
            ...look,
          },
        },
      });
    }
    if (laidOut.length) sections.push({ id: createId("section"), name: page.name, nodes: laidOut, ...(edges.length ? { edges } : {}) });
  }
  if (!sections.length) throw new ImportError("That Visio file has no shapes to import.");

  const fixes: string[] = [];
  if (made.length) {
    fixes.push(`Made ${made.length} legend categor${made.length === 1 ? "y" : "ies"} from the fill colours used, named "${IMPORTED_CATEGORY} #…". Rename them to say what each colour means.`);
  }
  if (fields.length) fixes.push(`Kept the Shape Data as ${fields.length} field${fields.length === 1 ? "" : "s"}: ${fields.slice(0, 5).join(", ")}${fields.length > 5 ? "…" : ""}.`);
  if (layers.length) fixes.push(`Kept ${layers.length} layer${layers.length === 1 ? "" : "s"}.`);
  if (counts.groups) fixes.push(`Opened up ${counts.groups} group${counts.groups === 1 ? "" : "s"} of named shapes into their shapes.`);
  if (counts.joined) fixes.push(`Joined ${counts.joined} line${counts.joined === 1 ? "" : "s"} that weren't glued to the shapes ${counts.joined === 1 ? "its" : "their"} ends touch.`);
  if (counts.pictures) fixes.push(`Left out ${counts.pictures} picture${counts.pictures === 1 ? "" : "s"} or embedded object${counts.pictures === 1 ? "" : "s"}; images don't come across.`);
  if (counts.lines) fixes.push(`Drew ${counts.lines} line${counts.lines === 1 ? "" : "s"} joined to nothing as free lines.`);
  if (counts.loose) fixes.push(`${counts.loose} connector${counts.loose === 1 ? " was" : "s were"} glued at one end only, so came in as free lines.`);
  fixes.push(
    counts.themed
      ? "Theme colours came in as plain fills (gradients as their first colour); arrow sizes as the standard size."
      : "Gradients came in as plain fills; arrow sizes as the standard size.",
  );
  return { sections, legend: made, layers, fields, fixes };
}
