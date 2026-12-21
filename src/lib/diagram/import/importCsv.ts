import { NAME_COLUMNS, SKIPPED_COLUMNS, builtInDetail, parseCsv, tidyFieldName, MAX_FIELDS, MAX_FIELD_VALUE } from "../features/fields";
import { COMPONENT_ICONS, type ComponentIconKey } from "../features/componentIcons";
import type { ConnectionDirection } from "../types";
import type { GraphBox, GraphLink } from "./importGraph";
import { ImportError } from "./importMermaid";

/**
 * A component list or a connection list from a spreadsheet, read as tabs: the CSVs Building Block exports come back
 * as they went out, and a list a team keeps elsewhere (a CMDB export, a service catalogue) becomes a diagram.
 * Component lists need a Name column; connection lists need From and To. A Section (or Tab) column splits the rows
 * into tabs; rows of an internal design ("Part of") are left out.
 */
export interface CsvGraph {
  tabs: { name: string; boxes: GraphBox[]; links: GraphLink[] }[];
  fields: string[];
  fixes: string[];
}

const DIRECTIONS: Record<string, ConnectionDirection> = {
  "one way": "forward", forward: "forward", "->": "forward",
  "both ways": "both", both: "both", "two way": "both", "<->": "both",
  "no arrow": "none", none: "none", "-": "none",
};
const MAX_CSV_ROWS = 5000;

export function isCsv(text: string, fileName = ""): boolean {
  if (/\.csv$/i.test(fileName)) return true;
  const header = text.replace(/^﻿/, "").split(/\r?\n/, 1)[0].toLowerCase();
  return /(^|[,;])\s*"?(name|from)"?\s*([,;]|$)/.test(header) && /[,;]/.test(header) && !/^\s*[<{]/.test(header);
}

export function parseCsvGraph(text: string, fallbackName: string): CsvGraph {
  const rows = parseCsv(text).filter((row) => row.some((cell) => cell.trim()));
  if (rows.length < 2) throw new ImportError("That CSV has no rows under its headings.");
  const headings = rows[0].map((heading) => heading.trim().toLowerCase());
  const column = (...names: string[]) => headings.findIndex((heading) => names.includes(heading));
  const section = column("section", "tab", "page");
  const partOf = column("part of");
  const from = column("from", "source");
  const to = column("to", "target", "destination");
  const name = headings.findIndex((heading) => NAME_COLUMNS.includes(heading));
  const fixes: string[] = [];
  const body = rows.slice(1, MAX_CSV_ROWS + 1);
  if (rows.length - 1 > MAX_CSV_ROWS) fixes.push(`Read the first ${MAX_CSV_ROWS} rows only.`);
  const tabs = new Map<string, { name: string; boxes: Map<string, GraphBox>; links: GraphLink[] }>();
  const tabFor = (row: string[]) => {
    const tabName = (section >= 0 ? row[section]?.trim() : "") || fallbackName;
    let tab = tabs.get(tabName.toLowerCase());
    if (!tab) tabs.set(tabName.toLowerCase(), (tab = { name: tabName, boxes: new Map(), links: [] }));
    return tab;
  };
  const keyOf = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase();
  const fields: string[] = [];
  let inside = 0;

  if (from >= 0 && to >= 0 && name < 0) {
    const direction = column("direction");
    const line = column("line", "style");
    const flows = column("what flows", "label", "data", "flows");
    const protocol = column("protocol or technology", "protocol", "technology");
    const description = column("description", "notes");
    for (const row of body) {
      if (partOf >= 0 && row[partOf]?.trim()) {
        inside++;
        continue;
      }
      const source = row[from]?.trim();
      const target = row[to]?.trim();
      if (!source || !target) continue;
      const tab = tabFor(row);
      for (const label of [source, target]) if (!tab.boxes.has(keyOf(label))) tab.boxes.set(keyOf(label), { key: keyOf(label), label });
      tab.links.push({
        from: keyOf(source),
        to: keyOf(target),
        label: flows >= 0 ? row[flows] : undefined,
        protocol: protocol >= 0 ? row[protocol] : undefined,
        description: description >= 0 ? row[description] : undefined,
        dashed: line >= 0 && /dash|dot/i.test(row[line] ?? ""),
        direction: direction >= 0 ? DIRECTIONS[(row[direction] ?? "").trim().toLowerCase()] : undefined,
      });
    }
    fixes.push("Made a component for each name in From and To; import the component list too for their details.");
  } else if (name >= 0) {
    const type = column("type", "kind");
    const container = column("container", "in", "parent", "group");
    const category = column("category", "legend");
    const icon = column("icon");
    const detailColumns = headings.map((heading, index) => ({ index, detail: builtInDetail(heading) })).filter((entry) => entry.detail && entry.index !== name);
    // Every other column with a heading is one of the diagram's own fields.
    const fieldColumns = rows[0]
      .map((heading, index) => ({ index, field: tidyFieldName(heading) }))
      .filter(({ index, field }) => field && index !== name && !SKIPPED_COLUMNS.has(field.toLowerCase()) && !builtInDetail(field) && !["in", "parent", "group", "legend", "kind", "page"].includes(field.toLowerCase()))
      .slice(0, MAX_FIELDS);
    fields.push(...fieldColumns.map(({ field }) => field));
    const icons = new Map(COMPONENT_ICONS.map((entry) => [entry.label.toLowerCase(), entry.key as ComponentIconKey]));
    for (const row of body) {
      if (partOf >= 0 && row[partOf]?.trim()) {
        inside++;
        continue;
      }
      const label = row[name]?.trim();
      if (!label) continue;
      const tab = tabFor(row);
      const key = keyOf(label);
      if (tab.boxes.has(key) && !tab.boxes.get(key)!.container) continue;
      const box: GraphBox = { key, label, container: type >= 0 && /container|group|boundary|zone/i.test(row[type] ?? "") };
      const parent = container >= 0 ? row[container]?.trim() : "";
      if (parent) {
        box.parent = keyOf(parent);
        if (!tab.boxes.has(box.parent)) tab.boxes.set(box.parent, { key: box.parent, label: parent, container: true });
      }
      if (category >= 0 && row[category]?.trim()) box.category = row[category].trim();
      const iconKey = icon >= 0 ? icons.get((row[icon] ?? "").trim().toLowerCase()) : undefined;
      if (iconKey) box.icon = iconKey;
      for (const { index, detail } of detailColumns) {
        const value = row[index]?.trim();
        if (value && detail && detail !== "alt") box[detail] = value.slice(0, MAX_FIELD_VALUE);
      }
      const values = Object.fromEntries(fieldColumns.map(({ index, field }) => [field, (row[index] ?? "").trim().slice(0, MAX_FIELD_VALUE)]).filter(([, value]) => value));
      if (Object.keys(values).length) box.fields = values;
      // A container named before as a row's container keeps being a container.
      if (tab.boxes.get(key)?.container) box.container = true;
      tab.boxes.set(key, box);
    }
  } else {
    throw new ImportError("A CSV to import needs a Name column (a component list) or From and To columns (a connection list).");
  }
  if (inside) fixes.push(`Left out ${inside} row${inside === 1 ? "" : "s"} from internal designs ("Part of"); this import draws tabs only.`);
  const result = [...tabs.values()].filter((tab) => tab.boxes.size).map((tab) => ({ name: tab.name, boxes: [...tab.boxes.values()], links: tab.links }));
  if (!result.length) throw new ImportError("That CSV has no components to draw.");
  return { tabs: result, fields, fixes };
}
