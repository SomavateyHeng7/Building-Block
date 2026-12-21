import type { BlockNodeData, Diagram, DiagramNode, DiagramSection } from "../types";

/**
 * One component in many views, as C4 and Structurizr work: the same "Orders API" on the overview, the payments tab and
 * inside the shop's internal design is one thing, so renaming it or setting its owner in one view does it in all.
 * Each copy keeps its own place, size, shape and look; what it is (below) is shared.
 */
export const LINKED_FIELDS = ["label", "colorKey", "icon", "technology", "owner", "description", "notes", "link", "fields"] as const;

export interface LinkedPlace {
  sectionId: string;
  /** Set when the copy is inside this component's internal design. */
  detailId?: string;
  /** "Payments", or "Payments › Shop" inside an internal design. */
  where: string;
  node: DiagramNode;
}

/** Every block in every view, with where it is. */
export function* everyBlock(diagram: Pick<Diagram, "sections">): Generator<LinkedPlace> {
  for (const section of diagram.sections) {
    for (const node of section.nodes) {
      if (node.data.kind !== "block") continue;
      yield { sectionId: section.id, where: section.name, node };
      for (const inner of node.data.detail?.nodes ?? []) {
        if (inner.data.kind === "block") yield { sectionId: section.id, detailId: node.id, where: `${section.name} › ${node.data.label}`, node: inner };
      }
    }
  }
}

const placesCache = new WeakMap<DiagramSection[], Map<string, LinkedPlace[]>>();

/** Each `ref` shown in more than one place, with the places, worked out once per version of the diagram. */
export function linkedPlaces(diagram: Pick<Diagram, "sections">): ReadonlyMap<string, LinkedPlace[]> {
  let places = placesCache.get(diagram.sections);
  if (!places) {
    places = new Map();
    for (const place of everyBlock(diagram)) {
      const ref = (place.node.data as BlockNodeData).ref;
      if (ref) places.set(ref, [...(places.get(ref) ?? []), place]);
    }
    for (const [ref, list] of places) if (list.length < 2) places.delete(ref);
    placesCache.set(diagram.sections, places);
  }
  return places;
}

/** Where else a component is shown: its other copies' places. */
export function otherPlaces(diagram: Pick<Diagram, "sections">, node: DiagramNode): LinkedPlace[] {
  const ref = node.data.kind === "block" ? node.data.ref : undefined;
  return ref ? (linkedPlaces(diagram).get(ref) ?? []).filter((place) => place.node !== node) : [];
}

function sortKeys(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}

function linkedValue(data: BlockNodeData): string {
  return JSON.stringify(LINKED_FIELDS.map((field) => sortKeys(data[field]) ?? null));
}

function withValue(data: BlockNodeData, from: BlockNodeData): BlockNodeData {
  const next = { ...data };
  for (const field of LINKED_FIELDS) {
    if (from[field] === undefined) delete next[field];
    else (next as Record<string, unknown>)[field] = from[field];
  }
  return next;
}

function mapBlocks(diagram: Diagram, fn: (data: BlockNodeData) => BlockNodeData): DiagramSection[] {
  const map = (node: DiagramNode): DiagramNode => {
    if (node.data.kind !== "block") return node;
    let data = fn(node.data);
    if (data.detail?.nodes.length) {
      const inner = data.detail.nodes.map(map);
      if (inner.some((child, index) => child !== data.detail!.nodes[index])) data = { ...data, detail: { ...data.detail, nodes: inner } };
    }
    return data === node.data ? node : ({ ...node, data } as DiagramNode);
  };
  return diagram.sections.map((section) => {
    const nodes = section.nodes.map(map);
    return nodes.some((node, index) => node !== section.nodes[index]) ? { ...section, nodes } : section;
  });
}

/**
 * After an edit, every copy of a component takes what the edited copy now is: a copy whose name, category, icon or
 * details differ from how the group was before is the one that was edited. Copies left alone are kept as they are.
 */
export function syncLinkedComponents(before: Diagram, after: Diagram): Diagram {
  if (before.sections === after.sections) return after;
  const linked = linkedPlaces(after);
  if (!linked.size) return after;
  const was = new Map<string, string>();
  for (const place of everyBlock(before)) {
    const data = place.node.data as BlockNodeData;
    if (data.ref && !was.has(data.ref)) was.set(data.ref, linkedValue(data));
  }
  const sources = new Map<string, BlockNodeData>();
  for (const [ref, places] of linked) {
    const before = was.get(ref);
    const edited = places.find((place) => linkedValue(place.node.data as BlockNodeData) !== before);
    if (!edited) continue;
    const value = linkedValue(edited.node.data as BlockNodeData);
    if (places.some((place) => linkedValue(place.node.data as BlockNodeData) !== value)) sources.set(ref, edited.node.data as BlockNodeData);
  }
  if (!sources.size) return after;
  const sections = mapBlocks(after, (data) => {
    const source = data.ref ? sources.get(data.ref) : undefined;
    return source && source !== data && linkedValue(data) !== linkedValue(source) ? withValue(data, source) : data;
  });
  return { ...after, sections };
}

/** A copy that should stand on its own (pasted, duplicated, a tab duplicated): its link, and its parts', taken off. */
export function unlinkedCopy<T extends DiagramNode>(node: T): T {
  if (node.data.kind !== "block" || (!node.data.ref && !node.data.detail?.nodes.some((inner) => inner.data.kind === "block" && inner.data.ref))) return node;
  const data: BlockNodeData = { ...node.data };
  delete data.ref;
  if (data.detail) data.detail = { ...data.detail, nodes: data.detail.nodes.map((inner) => unlinkedCopy(inner)) };
  return { ...node, data };
}

/** Takes the link off copies no other view shows any more (the rest were deleted or unlinked). */
export function dropLonelyRefs(diagram: Diagram): Diagram {
  const counts = new Map<string, number>();
  for (const place of everyBlock(diagram)) {
    const ref = (place.node.data as BlockNodeData).ref;
    if (ref) counts.set(ref, (counts.get(ref) ?? 0) + 1);
  }
  if (![...counts.values()].some((count) => count < 2)) return diagram;
  const sections = mapBlocks(diagram, (data) => {
    if (!data.ref || (counts.get(data.ref) ?? 0) > 1) return data;
    const next = { ...data };
    delete next.ref;
    return next;
  });
  return { ...diagram, sections };
}
