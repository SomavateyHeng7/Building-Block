import type { Diagram, DiagramEdge, DiagramNode, DiagramSection, SequenceDiagram } from "../types";

/**
 * Find and replace (Visio's Replace, Ctrl+H): the words people write on a diagram, everywhere at once. Covers every
 * tab and internal design: names and text boxes, technology, owner, description and notes, connections' captions,
 * protocols and descriptions, and a sequence's participants, messages, notes and frame labels. Ids, links, colours
 * and comments are left alone (a comment is someone else's words).
 */

export interface ReplaceOptions {
  /** Match capitals exactly. Off: "api" finds "API". */
  matchCase?: boolean;
  /** Only whole words: "API" doesn't find "APIs". */
  wholeWord?: boolean;
}

/** The pattern `find` is looked for with, or null when there's nothing to find. */
export function replacePattern(find: string, options: ReplaceOptions = {}): RegExp | null {
  if (!find) return null;
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Unicode-aware word edges, so "Zürich" and "API" are words in any language.
  const body = options.wholeWord ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])` : escaped;
  return new RegExp(body, `gu${options.matchCase ? "" : "i"}`);
}

/** How many times the pattern is in `text`. */
function countIn(text: string | undefined, pattern: RegExp): number {
  if (!text) return 0;
  pattern.lastIndex = 0;
  return text.match(pattern)?.length ?? 0;
}

interface Pass {
  pattern: RegExp;
  replacement: string;
  count: number;
}

/** `text` with every match replaced, counting them; the same string when nothing matched. */
function swap<T extends string | undefined>(text: T, pass: Pass): T {
  if (!text) return text;
  const found = countIn(text, pass.pattern);
  if (!found) return text;
  pass.count += found;
  pass.pattern.lastIndex = 0;
  // A function, so "$&" or "$1" typed as the replacement are kept as typed.
  return text.replace(pass.pattern, () => pass.replacement) as T;
}

/** Applies `swap` to the listed text fields of an object, returning the object itself when none changed. */
function swapFields<T extends object>(item: T, fields: readonly (keyof T)[], pass: Pass): T {
  let changed: T | null = null;
  for (const field of fields) {
    const value = item[field];
    if (typeof value !== "string") continue;
    const next = swap(value, pass);
    if (next !== value) {
      changed ??= { ...item };
      changed[field] = next as T[keyof T];
    }
  }
  return changed ?? item;
}

const NODE_FIELDS = ["label", "technology", "owner", "description", "notes"] as const;
const EDGE_FIELDS = ["label", "protocol", "description"] as const satisfies readonly (keyof DiagramEdge)[];

function replaceInNodes(nodes: DiagramNode[], pass: Pass): DiagramNode[] {
  let changed = false;
  const next = nodes.map((node) => {
    let data = swapFields(node.data, NODE_FIELDS as readonly (keyof typeof node.data)[], pass);
    if (data.kind === "block" && data.detail) {
      const nodesInside = replaceInNodes(data.detail.nodes, pass);
      const edgesInside = replaceInEdges(data.detail.edges, pass);
      if (nodesInside !== data.detail.nodes || edgesInside !== data.detail.edges) {
        data = { ...data, detail: { ...data.detail, nodes: nodesInside, ...(edgesInside ? { edges: edgesInside } : {}) } };
      }
    }
    if (data === node.data) return node;
    changed = true;
    return { ...node, data } as DiagramNode;
  });
  return changed ? next : nodes;
}

function replaceInEdges(edges: DiagramEdge[] | undefined, pass: Pass): DiagramEdge[] | undefined {
  if (!edges) return edges;
  let changed = false;
  const next = edges.map((edge) => {
    const swapped = swapFields(edge, EDGE_FIELDS, pass);
    if (swapped !== edge) changed = true;
    return swapped;
  });
  return changed ? next : edges;
}

function replaceInSequence(sequence: SequenceDiagram, pass: Pass): SequenceDiagram {
  let changed = false;
  const participants = sequence.participants.map((participant) => {
    const swapped = swapFields(participant, ["label", "description"], pass);
    if (swapped !== participant) changed = true;
    return swapped;
  });
  const steps = sequence.steps.map((step) => {
    const swapped =
      step.type === "message" ? swapFields(step, ["label", "protocol"], pass)
      : step.type === "note" ? swapFields(step, ["text"], pass)
      : step.type === "block" || step.type === "else" ? swapFields(step, ["label"], pass)
      : step;
    if (swapped !== step) changed = true;
    return swapped;
  });
  return changed ? { ...sequence, participants, steps } : sequence;
}

function replaceInSection(section: DiagramSection, pass: Pass): DiagramSection {
  const nodes = replaceInNodes(section.nodes, pass);
  const edges = replaceInEdges(section.edges, pass);
  const sequence = section.sequence ? replaceInSequence(section.sequence, pass) : undefined;
  if (nodes === section.nodes && edges === section.edges && sequence === section.sequence) return section;
  return { ...section, nodes, ...(edges ? { edges } : {}), ...(sequence ? { sequence } : {}) };
}

/**
 * Every match of `find` in the diagram replaced with `replacement`. With `sectionId`, only that tab (its internal
 * designs included). Returns the same diagram object when nothing matched, and how many were replaced.
 */
export function replaceInDiagram(
  diagram: Diagram,
  find: string,
  replacement: string,
  options: ReplaceOptions & { sectionId?: string } = {},
): { diagram: Diagram; count: number } {
  const pattern = replacePattern(find, options);
  if (!pattern) return { diagram, count: 0 };
  const pass: Pass = { pattern, replacement, count: 0 };
  const sections = diagram.sections.map((section) =>
    options.sectionId && section.id !== options.sectionId ? section : replaceInSection(section, pass),
  );
  if (!pass.count) return { diagram, count: 0 };
  return { diagram: { ...diagram, sections }, count: pass.count };
}

/** How many matches a replace would change, without changing anything (for the dialog's count). */
export function countMatches(diagram: Diagram, find: string, options: ReplaceOptions & { sectionId?: string } = {}): number {
  return replaceInDiagram(diagram, find, "", options).count;
}
