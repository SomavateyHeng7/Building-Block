import { createBlankSection, createId } from "../factory";
import { tidyLayout, type TidyDirection } from "../layout/autoLayout";
import { PALETTE } from "../palette";
import { shapeInfo } from "../shapes";
import type { BlockShape, ConnectionDirection, DiagramEdge, DiagramNode, DiagramSection, LegendEntry } from "../types";
import type { ComponentIconKey } from "../features/componentIcons";

/**
 * Importers that read what's connected to what, with no drawing (Mermaid flowcharts, Terraform, CSV lists), describe
 * it as boxes and links; this turns that into a tab, laid out by the same tidy layout the editor uses.
 */
export interface GraphBox {
  /** The importer's own name for it, used by links and `parent`. */
  key: string;
  label: string;
  container?: boolean;
  /** The key of the container it's in. */
  parent?: string;
  shape?: BlockShape;
  icon?: ComponentIconKey;
  /** A legend category, by name: one the diagram has, or a new one. */
  category?: string;
  technology?: string;
  owner?: string;
  description?: string;
  notes?: string;
  link?: string;
  fields?: Record<string, string>;
}

export interface GraphLink {
  from: string;
  to: string;
  label?: string;
  protocol?: string;
  description?: string;
  dashed?: boolean;
  thick?: boolean;
  direction?: ConnectionDirection;
}

const BLOCK_SIZE = { width: 160, height: 56 };
const CONTAINER_SIZE = { width: 320, height: 220 };
export const MAX_GRAPH_BOXES = 2000;

/**
 * A tab from boxes and links. Links between unknown keys, to themselves or repeated are left out (and counted in
 * `skipped`). A container that is its own ancestor is taken out of its parent. Categories are matched to `legend` by
 * name, any case; new ones are returned in `newLegend` with the next unused palette colours.
 */
export function sectionFromGraph(
  name: string,
  boxes: GraphBox[],
  links: GraphLink[],
  options: { direction?: TidyDirection; legend?: LegendEntry[] } = {},
): { section: DiagramSection; newLegend: LegendEntry[]; skipped: number } {
  const legend = options.legend ?? [];
  const newLegend: LegendEntry[] = [];
  const used = new Set(legend.map((entry) => entry.color.toLowerCase()));
  const categoryKey = (label: string | undefined): string | undefined => {
    const wanted = label?.trim();
    if (!wanted) return undefined;
    const found = [...legend, ...newLegend].find((entry) => entry.label.toLowerCase() === wanted.toLowerCase());
    if (found) return found.key;
    const color = PALETTE.find((candidate) => !used.has(candidate.hex.toLowerCase()))?.hex ?? PALETTE[newLegend.length % PALETTE.length].hex;
    used.add(color.toLowerCase());
    const entry = { key: createId("legend"), label: wanted.slice(0, 80), color };
    newLegend.push(entry);
    return entry.key;
  };

  const kept = boxes.slice(0, MAX_GRAPH_BOXES);
  const byKey = new Map<string, GraphBox>();
  for (const box of kept) if (!byKey.has(box.key)) byKey.set(box.key, box);
  const ids = new Map([...byKey.keys()].map((key) => [key, createId(byKey.get(key)!.container ? "container" : "block")]));
  // Only containers hold things, and never themselves (a loop of `parent`s is cut where it closes).
  const parentOf = (box: GraphBox): string | undefined => {
    const parent = box.parent ? byKey.get(box.parent) : undefined;
    if (!parent?.container || parent.key === box.key) return undefined;
    const seen = new Set([box.key]);
    for (let at: GraphBox | undefined = parent; at; at = at.parent ? byKey.get(at.parent) : undefined) {
      if (seen.has(at.key)) return undefined;
      seen.add(at.key);
    }
    return parent.key;
  };

  const nodes: DiagramNode[] = [...byKey.values()].map((box) => {
    const parent = parentOf(box);
    const details = {
      ...(box.technology?.trim() && !box.container ? { technology: box.technology.trim() } : {}),
      ...(box.owner?.trim() ? { owner: box.owner.trim() } : {}),
      ...(box.description?.trim() ? { description: box.description.trim() } : {}),
      ...(box.notes?.trim() ? { notes: box.notes.trim() } : {}),
      ...(box.link && /^https?:\/\//i.test(box.link.trim()) ? { link: box.link.trim() } : {}),
      ...(box.fields && Object.keys(box.fields).length ? { fields: box.fields } : {}),
    };
    const colorKey = categoryKey(box.category);
    const common = { id: ids.get(box.key)!, position: { x: 0, y: 0 }, ...(parent ? { parentId: ids.get(parent)! } : {}) };
    if (box.container) {
      return { ...common, type: "container", size: { ...CONTAINER_SIZE }, data: { kind: "container", label: box.label, ...(colorKey ? { colorKey } : {}), ...details } };
    }
    return {
      ...common,
      type: "block",
      size: box.shape ? { ...shapeInfo(box.shape).size } : { ...BLOCK_SIZE },
      data: {
        kind: "block",
        label: box.label,
        containerId: parent ? ids.get(parent)! : null,
        ...(colorKey ? { colorKey } : {}),
        ...(box.shape && box.shape !== "process" ? { shape: box.shape } : {}),
        ...(box.icon ? { icon: box.icon } : {}),
        ...details,
      },
    } as DiagramNode;
  });

  const blocks = new Set(nodes.filter((node) => node.type === "block").map((node) => node.id));
  const seen = new Set<string>();
  const edges: DiagramEdge[] = [];
  let skipped = 0;
  for (const link of links) {
    const source = ids.get(link.from);
    const target = ids.get(link.to);
    const key = `${source}>${target}>${link.label ?? ""}`;
    if (!source || !target || source === target || !blocks.has(source) || !blocks.has(target) || seen.has(key)) {
      skipped++;
      continue;
    }
    seen.add(key);
    edges.push({
      id: createId("edge"),
      source,
      target,
      ...(link.label?.trim() ? { label: link.label.trim() } : {}),
      ...(link.protocol?.trim() ? { protocol: link.protocol.trim() } : {}),
      ...(link.description?.trim() ? { description: link.description.trim() } : {}),
      ...(link.dashed ? { style: "dashed" as const } : {}),
      ...(link.thick ? { weight: "thick" as const } : {}),
      ...(link.direction && link.direction !== "forward" ? { direction: link.direction } : {}),
    });
  }

  const laid = tidyLayout(nodes, edges, options.direction ?? "LR");
  return { section: { ...createBlankSection(name), nodes: laid.nodes, edges: laid.edges }, newLegend, skipped };
}
