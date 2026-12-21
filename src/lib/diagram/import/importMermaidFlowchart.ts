import { MAX_MERMAID_LINE } from "../limits";
import type { TidyDirection } from "../layout/autoLayout";
import type { BlockShape, ConnectionDirection } from "../types";
import type { GraphBox, GraphLink } from "./importGraph";
import { ImportError } from "./importMermaid";
import { MAX_CODE_POINT } from "./xml";

/** A Mermaid `flowchart` (or `graph`) read as boxes and links, ready for `sectionFromGraph`. */
export interface MermaidFlowchart {
  title?: string;
  direction: TidyDirection;
  boxes: GraphBox[];
  links: GraphLink[];
  fixes: string[];
}

const HEADER = /^(flowchart|graph)\b\s*(TB|TD|BT|RL|LR)?\s*;?\s*$/i;
/** Lines that only change how Mermaid draws, with nothing to keep. */
const STYLING = /^(classDef|class|style|linkStyle|click|accTitle|accDescr|direction)\b/;
const SUBGRAPH = /^subgraph\s+(.+)$/i;

/** Whether the text (or the first ```mermaid block in it) is a Mermaid flowchart. */
export function isMermaidFlowchart(text: string): boolean {
  return /^\s*(flowchart|graph)\b/m.test(flowchartSource(text).replace(/^---[\s\S]*?\n---\s*\n/, "").replace(/^\s*%%.*$/gm, ""));
}

function flowchartSource(text: string): string {
  const fences = [...text.matchAll(/```mermaid[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1]);
  return fences.find((block) => /^\s*(flowchart|graph)\b/m.test(block)) ?? (fences.length ? fences[0] : text);
}

/** A label as written: quotes, Markdown backticks and <br> taken off, Mermaid's #35;-style codes read. */
function cleanLabel(text: string): string {
  let label = text.trim();
  if (/^"[\s\S]*"$/.test(label)) label = label.slice(1, -1);
  if (/^`[\s\S]*`$/.test(label)) label = label.slice(1, -1);
  return label
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/#(\d+);/g, (match, code: string) => (Number(code) <= MAX_CODE_POINT ? String.fromCodePoint(Number(code)) : match))
    .replace(/#quot;/g, '"')
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Mermaid's brackets, longest first, and the shape each draws. */
const BRACKETS: { open: string; close: string[]; shape: BlockShape | "plain" | "rounded" }[] = [
  { open: "(((", close: [")))"], shape: "ellipse" },
  { open: "((", close: ["))"], shape: "ellipse" },
  { open: "([", close: ["])"], shape: "terminal" },
  { open: "[(", close: [")]"], shape: "database" },
  { open: "[[", close: ["]]"], shape: "subprocess" },
  { open: "{{", close: ["}}"], shape: "hexagon" },
  { open: "[/", close: ["/]", "\\]"], shape: "data" },
  { open: "[\\", close: ["\\]", "/]"], shape: "data" },
  { open: ">", close: ["]"], shape: "plain" },
  { open: "{", close: ["}"], shape: "decision" },
  { open: "(", close: [")"], shape: "rounded" },
  { open: "[", close: ["]"], shape: "plain" },
];

/** Mermaid 11's `A@{ shape: cyl }` names. */
const NAMED_SHAPES: Record<string, BlockShape | "plain"> = {
  rect: "plain", proc: "plain", process: "plain", rounded: "plain", event: "plain",
  stadium: "terminal", pill: "terminal", terminal: "terminal",
  cyl: "database", "lin-cyl": "database", database: "database", db: "database",
  diam: "decision", diamond: "decision", decision: "decision", question: "decision",
  hex: "hexagon", hexagon: "hexagon", prepare: "hexagon",
  circle: "ellipse", circ: "ellipse", "dbl-circ": "ellipse", "sm-circ": "ellipse", "f-circ": "ellipse",
  doc: "document", document: "document", docs: "document",
  "lean-r": "data", "lean-l": "data", "in-out": "data", "lean-right": "data", "lean-left": "data",
  subproc: "subprocess", subprocess: "subprocess", "fr-rect": "subprocess",
  cloud: "cloud", "comment": "note", brace: "note", "brace-r": "note", braces: "note",
  tri: "triangle", triangle: "triangle", flag: "arrow",
};

interface NodeRef {
  id: string;
  label?: string;
  shape?: BlockShape | "plain" | "rounded";
}

const ID = /^[A-Za-z0-9_À-￿][\wÀ-￿-]*/;

/** Reads one node (`A`, `A[Label]`, `A@{ shape: cyl, label: "DB" }`, `A:::style`) from the start of `text`. */
function readNode(text: string): { node: NodeRef; rest: string } | null {
  const trimmed = text.trimStart();
  const id = ID.exec(trimmed)?.[0];
  if (!id) return null;
  // `A-->B` with no spaces: the id stops before a link.
  const cut = id.search(/--|==|-\./);
  const name = cut > 0 ? id.slice(0, cut) : id;
  let rest = trimmed.slice(name.length);
  const node: NodeRef = { id: name };
  if (rest.startsWith("@{")) {
    const end = rest.indexOf("}");
    if (end < 0) return null;
    const body = rest.slice(2, end);
    const shape = /shape\s*:\s*"?([\w-]+)"?/.exec(body)?.[1]?.toLowerCase();
    const label = /label\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(body)?.[1] ?? /label\s*:\s*([^,}]+)/.exec(body)?.[1];
    if (shape) node.shape = NAMED_SHAPES[shape] ?? "plain";
    if (label !== undefined) node.label = cleanLabel(label);
    rest = rest.slice(end + 1);
  } else {
    for (const bracket of BRACKETS) {
      if (!rest.startsWith(bracket.open)) continue;
      const inner = rest.slice(bracket.open.length);
      // A quoted label may hold the closing bracket.
      const quoted = /^\s*"(?:[^"\\]|\\.)*"/.exec(inner)?.[0];
      const from = quoted ? quoted.length : 0;
      const ends = bracket.close.map((close) => ({ close, at: inner.indexOf(close, from) })).filter((end) => end.at >= 0);
      if (!ends.length) return null;
      const end = ends.reduce((best, candidate) => (candidate.at < best.at ? candidate : best));
      node.label = cleanLabel(inner.slice(0, end.at));
      node.shape = bracket.shape;
      rest = inner.slice(end.at + end.close.length);
      break;
    }
  }
  const style = /^:::[\w-]+/.exec(rest);
  if (style) rest = rest.slice(style[0].length);
  return { node, rest };
}

interface LinkInfo {
  label?: string;
  dashed: boolean;
  thick: boolean;
  direction: ConnectionDirection;
}

// `A -- text --> B`, `A -. text .-> B`, `A == text ==> B`
const TEXT_LINK = /^\s*(<?)(--|==|-\.)\s+(.+?)\s+(-{2,}|={2,}|\.+-)([>xo]?)(?=[\s&A-Za-z0-9_"(\[{]|$)/;
// `A --> B`, `A -.-> B`, `A ==>|text| B`, `A <--> B`, `A --- B`, `A ~~~ B`
const LINK = /^\s*([<xo]?)(-{2,}|={2,}|-?\.+-|~{3,})([>xo]?)(?:\s*\|([^|]*)\|)?/;

function readLink(text: string): { link: LinkInfo; rest: string; invisible: boolean; reversed: boolean } | null {
  const withText = TEXT_LINK.exec(text);
  const match = withText ?? LINK.exec(text);
  if (!match) return null;
  const [all, start, line] = match;
  // TEXT_LINK: <, opening, text, closing, end. LINK: <, line, end, |text|.
  const end = withText ? match[5] : match[3];
  const label = withText ? match[3] : match[4];
  const body = withText ? `${line}${match[4]}` : line;
  const arrows = !!end;
  const direction: ConnectionDirection = start && arrows ? "both" : arrows || start ? "forward" : "none";
  return {
    link: { label: label ? cleanLabel(label) : undefined, dashed: body.includes("."), thick: body.includes("="), direction },
    rest: text.slice(all.length),
    invisible: line.startsWith("~"),
    // `A <-- B`: the arrow points back at A.
    reversed: !!start && !arrows,
  };
}

/** `A & B` */
function readGroup(text: string): { nodes: NodeRef[]; rest: string } | null {
  const nodes: NodeRef[] = [];
  let rest = text;
  for (;;) {
    const read = readNode(rest);
    if (!read) return nodes.length ? { nodes, rest } : null;
    nodes.push(read.node);
    rest = read.rest;
    const and = /^\s*&\s*/.exec(rest);
    if (!and) return { nodes, rest };
    rest = rest.slice(and[0].length);
  }
}

/** Splits on `;` outside quotes and brackets (Mermaid allows several statements on a line). */
function statements(line: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === '"') quoted = !quoted;
    else if (!quoted && "[({".includes(char)) depth++;
    else if (!quoted && "])}".includes(char)) depth = Math.max(0, depth - 1);
    else if (!quoted && depth === 0 && char === ";") {
      parts.push(line.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(line.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/**
 * Reads a Mermaid flowchart: nodes with their shapes and labels, links (with labels, dashed and thick lines, two-way
 * and no-arrow links, `&` groups and chains), and subgraphs as containers. Styling lines are skipped. A flowchart
 * with decisions, start/end or data shapes comes in as a flowchart (plain boxes as process steps); one with only
 * boxes, circles and databases comes in as architecture components.
 */
export function parseMermaidFlowchart(text: string): MermaidFlowchart {
  let source = flowchartSource(text).replace(/\r\n?/g, "\n");
  let title: string | undefined;
  const front = /^\s*---\n([\s\S]*?)\n---\s*\n/.exec(source);
  if (front) {
    title = /^title:\s*(.+)$/m.exec(front[1])?.[1]?.trim().replace(/^["']|["']$/g, "");
    source = source.slice(front[0].length);
  }
  const lines = source.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("%%"));
  const header = HEADER.exec(lines[0] ?? "");
  if (!header) throw new ImportError("That isn't a Mermaid flowchart: it should start with “flowchart LR” or “graph TD”.");
  const direction: TidyDirection = /^(LR|RL)$/i.test(header[2] ?? "") ? "LR" : "TB";

  const nodes = new Map<string, NodeRef & { parent?: string }>();
  const subgraphs = new Map<string, { label: string; parent?: string }>();
  const links: GraphLink[] = [];
  const stack: string[] = [];
  const fixes: string[] = [];
  let styling = 0;
  let unread = 0;
  let invisible = 0;
  let longLines = 0;

  const note = (ref: NodeRef) => {
    const known = nodes.get(ref.id);
    if (subgraphs.has(ref.id)) return;
    if (!known) nodes.set(ref.id, { ...ref, parent: stack.at(-1) });
    else {
      // As in Mermaid, naming a node inside a subgraph puts it there, even if it was drawn before.
      if (!known.parent && stack.length) known.parent = stack.at(-1);
      if (ref.label !== undefined && known.label === undefined) known.label = ref.label;
      if (ref.shape && !known.shape) known.shape = ref.shape;
    }
  };

  for (const line of lines.slice(1)) {
    if (line.length > MAX_MERMAID_LINE) {
      longLines++;
      continue;
    }
    for (const statement of statements(line)) {
      if (STYLING.test(statement)) {
        if (!statement.startsWith("direction")) styling++;
        continue;
      }
      const subgraph = SUBGRAPH.exec(statement);
      if (subgraph) {
        // `subgraph id [Title]`, `subgraph id["Title"]`, `subgraph "Title"` or `subgraph Some title`
        const spec = subgraph[1].trim();
        const bracketed = /^([\w-]+)\s*\[(.*)\]$/.exec(spec);
        const id = bracketed ? bracketed[1] : /^[\w-]+$/.test(spec) ? spec : cleanLabel(spec);
        const label = bracketed ? cleanLabel(bracketed[2]) : cleanLabel(spec);
        if (!subgraphs.has(id)) subgraphs.set(id, { label: label || id, parent: stack.at(-1) });
        nodes.delete(id);
        stack.push(id);
        continue;
      }
      if (/^end$/i.test(statement)) {
        stack.pop();
        continue;
      }
      const first = readGroup(statement);
      if (!first) {
        unread++;
        continue;
      }
      first.nodes.forEach(note);
      let from = first.nodes;
      let rest = first.rest;
      while (rest.trim()) {
        const link = readLink(rest);
        const next = link && readGroup(link.rest);
        if (!link || !next) {
          unread++;
          break;
        }
        next.nodes.forEach(note);
        if (link.invisible) invisible++;
        else for (const a of from) for (const b of next.nodes) links.push({ ...link.link, from: link.reversed ? b.id : a.id, to: link.reversed ? a.id : b.id });
        from = next.nodes;
        rest = next.rest;
      }
    }
  }
  if (!nodes.size) throw new ImportError("That flowchart has no steps to import.");

  const shapes = [...nodes.values()].map((node) => node.shape);
  // Decisions, starts and ends, data and documents make it a process; boxes, circles and databases can be a system.
  const flowchart = shapes.some((shape) => shape === "decision" || shape === "terminal" || shape === "data" || shape === "document" || shape === "subprocess");
  const boxes: GraphBox[] = [
    ...[...subgraphs].map(([key, subgraph]) => ({ key, label: subgraph.label, container: true, parent: subgraph.parent })),
    ...[...nodes.values()].map((node): GraphBox => {
      const shape = node.shape;
      const plain = !shape || shape === "plain" || shape === "rounded";
      return {
        key: node.id,
        label: node.label || node.id,
        parent: node.parent,
        ...(flowchart ? { shape: plain ? "process" : (shape as BlockShape) } : plain ? {} : shape === "database" ? { icon: "database" as const } : { shape: shape as BlockShape }),
      };
    }),
  ];

  const toContainers = links.filter((link) => subgraphs.has(link.from) || subgraphs.has(link.to)).length;
  if (styling) fixes.push(`Left out ${styling} styling line${styling === 1 ? "" : "s"} (colours, classes, clicks); the legend and shapes say what things are here.`);
  if (toContainers) fixes.push(`Left out ${toContainers} link${toContainers === 1 ? "" : "s"} to a whole subgraph: connect the components inside it.`);
  if (invisible) fixes.push(`Left out ${invisible} invisible link${invisible === 1 ? "" : "s"} (~~~), which only spaced things out.`);
  if (unread) fixes.push(`Skipped ${unread} line${unread === 1 ? "" : "s"} that couldn't be read.`);
  if (longLines) fixes.push(`Skipped ${longLines} line${longLines === 1 ? "" : "s"} longer than ${MAX_MERMAID_LINE} characters.`);
  return { title, direction, boxes, links: links.filter((link) => !subgraphs.has(link.from) && !subgraphs.has(link.to)), fixes };
}
