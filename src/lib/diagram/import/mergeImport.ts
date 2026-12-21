import type { Diagram, DiagramSection, Layer } from "../types";

/**
 * The layers and fields an import brings, joined to a diagram's own: a layer or field of the same name (any case) is
 * the one already there, and the imported shapes are moved onto it.
 */
export function mergeImportExtras(
  current: Pick<Diagram, "layers" | "fields">,
  result: { sections: DiagramSection[]; layers?: Layer[]; fields?: string[] },
): { sections: DiagramSection[]; layers?: Layer[]; fields?: string[] } {
  const layers = [...(current.layers ?? [])];
  const renamed = new Map<string, string>();
  for (const layer of result.layers ?? []) {
    const same = layers.find((existing) => existing.name.toLowerCase() === layer.name.toLowerCase());
    if (same) renamed.set(layer.id, same.id);
    else layers.push(layer);
  }
  const fields = [...(current.fields ?? [])];
  for (const field of result.fields ?? []) if (!fields.some((existing) => existing.toLowerCase() === field.toLowerCase())) fields.push(field);
  const fieldName = new Map(fields.map((field) => [field.toLowerCase(), field]));
  const fix = (node: DiagramSection["nodes"][number]): DiagramSection["nodes"][number] => {
    let next = node;
    if (node.layer && renamed.has(node.layer)) next = { ...next, layer: renamed.get(node.layer) };
    if (next.data.kind !== "text" && next.data.fields) {
      const values = Object.fromEntries(Object.entries(next.data.fields).map(([name, value]) => [fieldName.get(name.toLowerCase()) ?? name, value]));
      next = { ...next, data: { ...next.data, fields: values } } as typeof node;
    }
    if (next.data.kind === "block" && next.data.detail) {
      next = { ...next, data: { ...next.data, detail: { ...next.data.detail, nodes: next.data.detail.nodes.map(fix) } } } as typeof node;
    }
    return next;
  };
  return {
    sections: result.sections.map((section) => ({ ...section, nodes: section.nodes.map(fix) })),
    ...(layers.length ? { layers } : {}),
    ...(fields.length ? { fields } : {}),
  };
}
