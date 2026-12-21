import type { Diagram, DiagramNode, DiagramSection, NodeDetails } from "../types";

/**
 * The diagram's own fields (Visio's Shape Data): names the diagram lists (`Diagram.fields`), with a value on each
 * container or component (`NodeDetails.fields`), such as Cost, Version or SLA. They can be filled in one by one, or
 * for many components at once from a spreadsheet saved as CSV (`fillFromCsv`), and go out in the component list.
 */

export const MAX_FIELDS = 30;
export const MAX_FIELD_NAME = 40;
export const MAX_FIELD_VALUE = 500;

/** The details every component already has, which CSV columns of these names fill instead of a field. */
const BUILT_IN: Record<string, keyof Omit<NodeDetails, "fields">> = {
  technology: "technology",
  tech: "technology",
  owner: "owner",
  team: "owner",
  description: "description",
  notes: "notes",
  link: "link",
  url: "link",
  "alt text": "alt",
};
/** Columns naming the component a row is about. */
export const NAME_COLUMNS = ["name", "component", "label", "title"];
/** Columns the component list writes that say where a component is, not something about it. */
export const SKIPPED_COLUMNS = new Set(["section", "tab", "part of", "type", "container", "category", "icon"]);

/** A field name as kept: trimmed, one space between words, not too long. Empty when there's nothing left. */
export function tidyFieldName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, MAX_FIELD_NAME);
}

/** The built-in detail a column or Shape Data row of this name fills (Owner, Technology…), if it's one. */
export function builtInDetail(name: string): keyof Omit<NodeDetails, "fields"> | undefined {
  return BUILT_IN[name.trim().toLowerCase()];
}

/** Whether `name` would clash with a detail every component already has, or with another field. */
export function fieldNameTaken(name: string, existing: readonly string[]): boolean {
  const key = name.toLowerCase();
  return key in BUILT_IN || NAME_COLUMNS.includes(key) || existing.some((field) => field.toLowerCase() === key);
}

/**
 * Reads CSV as spreadsheets write it: commas or semicolons (whichever the first line uses more), quoted cells with
 * doubled quotes and line breaks inside, CRLF or LF, a byte-order mark. Blank lines are dropped.
 */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, "");
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const separator = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
      continue;
    }
    if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  // A cell the component list protected from running as a formula (`csvCell`) starts with an apostrophe.
  return rows
    .map((cells) => cells.map((value) => (/^'[=+\-@]/.test(value) ? value.slice(1) : value)))
    .filter((cells) => cells.some((value) => value.trim() !== ""));
}

const nameKey = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();

export interface CsvFillResult {
  diagram: Diagram;
  /** How many containers and components took a value. */
  updated: number;
  /** Names in the file that matched nothing in the diagram. */
  unmatched: string[];
  /** Fields the file added to the diagram's list. */
  addedFields: string[];
  /** Set when nothing could be done, saying why. */
  problem?: string;
}

/**
 * Fills containers' and components' details and fields from CSV: one row per component, matched by name (a Name,
 * Component or Label column, or else the first), on every tab and internal design, or only on the tab a Section
 * column names. Columns called Technology, Owner, Description, Notes, Link or Alt text fill those details; any
 * other column is a field, added to the diagram's list if it's new. Empty cells leave what's there. Reads the
 * component list the editor exports (Export › Component list), so it can be edited in a spreadsheet and read back.
 */
export function fillFromCsv(diagram: Diagram, text: string): CsvFillResult {
  const rows = parseCsv(text);
  const none = (problem: string): CsvFillResult => ({ diagram, updated: 0, unmatched: [], addedFields: [], problem });
  if (rows.length < 2) return none("The file needs a heading row and at least one row of values.");
  const headings = rows[0].map((heading) => tidyFieldName(heading));
  const lower = headings.map((heading) => heading.toLowerCase());
  let nameColumn = lower.findIndex((heading) => NAME_COLUMNS.includes(heading));
  if (nameColumn === -1) nameColumn = 0;
  const sectionColumn = lower.findIndex((heading) => heading === "section" || heading === "tab");
  const partOfColumn = lower.indexOf("part of");

  const fields = [...(diagram.fields ?? [])];
  const addedFields: string[] = [];
  type Column = { index: number; detail: keyof Omit<NodeDetails, "fields"> } | { index: number; field: string };
  const columns: Column[] = [];
  headings.forEach((heading, index) => {
    const key = lower[index];
    if (index === nameColumn || index === sectionColumn || index === partOfColumn || !heading || SKIPPED_COLUMNS.has(key)) return;
    if (key in BUILT_IN) {
      columns.push({ index, detail: BUILT_IN[key] });
      return;
    }
    const existing = fields.find((field) => field.toLowerCase() === key);
    if (existing) {
      columns.push({ index, field: existing });
    } else if (fields.length < MAX_FIELDS) {
      fields.push(heading);
      addedFields.push(heading);
      columns.push({ index, field: heading });
    }
  });
  if (!columns.length) return none("The file has a name column but nothing to fill in: add columns such as Owner or Cost.");

  // Every row's values, by the name (and tab) it's for; a later row for the same name adds to an earlier one.
  interface Values {
    section?: string;
    partOf?: string;
    row: string[];
    used: boolean;
    name: string;
  }
  const wanted: Values[] = rows
    .slice(1)
    .map((row) => ({
      name: row[nameColumn]?.trim() ?? "",
      section: sectionColumn >= 0 ? nameKey(row[sectionColumn] ?? "") || undefined : undefined,
      partOf: partOfColumn >= 0 ? nameKey(row[partOfColumn] ?? "") : undefined,
      row,
      used: false,
    }))
    .filter((values) => values.name);

  let updated = 0;
  const apply = (node: DiagramNode, section: DiagramSection, partOf: string): DiagramNode => {
    if (node.type === "text") return node;
    const key = nameKey(node.data.label);
    const matches = wanted.filter(
      (values) =>
        nameKey(values.name) === key &&
        (values.section === undefined || values.section === nameKey(section.name)) &&
        (values.partOf === undefined || values.partOf === partOf),
    );
    if (!matches.length) return node;
    let data = node.data;
    for (const values of matches) {
      values.used = true;
      for (const column of columns) {
        const value = values.row[column.index]?.trim().slice(0, MAX_FIELD_VALUE);
        if (!value) continue;
        if ("detail" in column) {
          if (column.detail === "link" && !/^https?:\/\//i.test(value)) continue;
          if (data[column.detail] !== value) data = { ...data, [column.detail]: value };
        } else if (data.fields?.[column.field] !== value) {
          data = { ...data, fields: { ...data.fields, [column.field]: value } };
        }
      }
    }
    if (data === node.data) return node;
    updated += 1;
    return { ...node, data } as DiagramNode;
  };

  const sections = diagram.sections.map((section) => {
    let changed = false;
    const nodes = section.nodes.map((node) => {
      let next = apply(node, section, "");
      const detail = next.data.kind === "block" ? next.data.detail : undefined;
      if (detail) {
        const partOf = nameKey(next.data.label);
        const inner = detail.nodes.map((child) => apply(child, section, partOf));
        if (inner.some((child, index) => child !== detail.nodes[index])) {
          next = { ...next, data: { ...next.data, detail: { ...detail, nodes: inner } } } as DiagramNode;
        }
      }
      if (next !== node) changed = true;
      return next;
    });
    return changed ? { ...section, nodes } : section;
  });

  const unmatched = [...new Set(wanted.filter((values) => !values.used).map((values) => values.name))];
  return {
    diagram: updated || addedFields.length ? { ...diagram, sections, ...(fields.length ? { fields } : {}) } : diagram,
    updated,
    unmatched,
    addedFields,
  };
}

/** Fields with values on the given shapes, in the diagram's order. */
export function fieldValues(diagram: Pick<Diagram, "fields">, node: DiagramNode): [string, string][] {
  const values = node.data.kind === "text" ? undefined : node.data.fields;
  if (!values) return [];
  return (diagram.fields ?? []).flatMap((name) => (values[name] ? [[name, values[name]] as [string, string]] : []));
}
