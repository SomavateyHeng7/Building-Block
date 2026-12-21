import { createBlankDiagram, createBlankSection } from "../factory";
import { parseDrawio } from "./importDrawio";
import { ImportError, parseMermaidSequence } from "./importMermaid";
import type { Diagram, DiagramSection, Layer, LegendEntry } from "../types";
import { MAX_EDGES, MAX_NODES, MAX_SECTIONS, fileSizeProblem } from "../limits";
import { DiagramFileError, parseDiagram } from "../validate";
import { parseVisio } from "./importVisio";
import { sectionFromGraph, type GraphBox, type GraphLink } from "./importGraph";
import { isMermaidFlowchart, parseMermaidFlowchart } from "./importMermaidFlowchart";
import { isTerraform, parseTerraform } from "./importTerraform";
import { isCsv, parseCsvGraph } from "./importCsv";
import type { TidyDirection } from "../layout/autoLayout";
export { mergeImportExtras } from "./mergeImport";

export { ImportError };

/** What an import adds: tabs, the legend categories they use that weren't there, and notes for the user. */
export interface ImportResult {
  /** A name for a new diagram, from the file name or the diagram's own title. */
  name: string;
  sections: DiagramSection[];
  legend: LegendEntry[];
  fixes: string[];
  /** Layers the shapes are on (from Visio), to add to the diagram's. */
  layers?: Layer[];
  /** Fields the shapes have values for (Visio's Shape Data), to add to the diagram's. */
  fields?: string[];
}

/** Files the importer reads. */
export const IMPORT_EXTENSIONS = [".vsdx", ".vsdm", ".vstx", ".vstm", ".vssx", ".vsd", ".vss", ".vst", ".vdx", ".drawio", ".xml", ".mmd", ".mermaid", ".md", ".txt", ".tf", ".csv"];

/** Visio drawings and templates (and stencils, to say what they are) are zip files, read as bytes rather than text. */
export function isVisioFile(fileName: string): boolean {
  return /\.vs[dts][xm]$/i.test(fileName);
}

/** Visio's binary formats before 2013 (.vsd drawings, .vss stencils, .vst templates) and its 2003 XML (.vdx). */
function isOldVisioFile(fileName: string): boolean {
  return /\.(vs[dst]|v[dst]x)$/i.test(fileName);
}

export function isImportable(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return IMPORT_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

function baseName(fileName: string): string {
  return fileName.replace(/(\.drawio)?\.(drawio|xml|mmd|mermaid|md|txt|vs[dts][xm]|tf|csv)$/i, "").trim();
}

/** The text of a file to import, refusing one that is too large before reading it. */
export async function readImportText(file: File): Promise<string> {
  const problem = fileSizeProblem(file);
  if (problem) throw new ImportError(problem);
  return file.text();
}

/**
 * Reads draw.io XML (architecture tabs) or Mermaid `sequenceDiagram` text (a sequence tab). `legend` is the
 * diagram's current one, so imported colours can reuse earlier imported categories. The result is passed
 * through the same checks as an opened file, so it is always a valid diagram. Throws ImportError with a
 * message for the user.
 */
export async function importDiagramText(text: string, fileName = "", legend: LegendEntry[] = []): Promise<ImportResult> {
  const trimmed = text.trim();
  if (!trimmed) throw new ImportError("There's nothing to import.");

  let result: ImportResult;
  if (trimmed.startsWith("<")) {
    const drawio = await parseDrawio(trimmed, legend);
    result = { name: baseName(fileName) || "Imported diagram", ...drawio };
  } else if (isTerraform(trimmed, fileName)) {
    const terraform = parseTerraform(trimmed);
    const name = baseName(fileName) || "Infrastructure";
    result = fromGraph(name, [{ name, ...terraform }], "LR", legend, terraform.fixes);
  } else if (isCsv(trimmed, fileName)) {
    const csv = parseCsvGraph(trimmed, baseName(fileName) || "Imported list");
    result = fromGraph(baseName(fileName) || csv.tabs[0].name, csv.tabs, "LR", legend, csv.fixes);
    if (csv.fields.length) result.fields = csv.fields;
  } else if (isMermaidFlowchart(trimmed)) {
    const flowchart = parseMermaidFlowchart(trimmed);
    const name = flowchart.title || baseName(fileName) || "Flowchart";
    result = fromGraph(name, [{ name, ...flowchart }], flowchart.direction, legend, flowchart.fixes);
  } else {
    const mermaid = parseMermaidSequence(trimmed);
    const name = mermaid.title || baseName(fileName) || "Sequence";
    const section = { ...createBlankSection(name, "sequence"), sequence: mermaid.sequence };
    result = { name, sections: [section], legend: [], fixes: mermaid.fixes };
  }

  return checked(result, legend);
}

/** Tabs drawn from boxes and links (`sectionFromGraph`), sharing the legend categories they make. */
function fromGraph(
  name: string,
  tabs: { name: string; boxes: GraphBox[]; links: GraphLink[] }[],
  direction: TidyDirection,
  legend: LegendEntry[],
  fixes: string[],
): ImportResult {
  const added: LegendEntry[] = [];
  let skipped = 0;
  const sections = tabs.map((tab) => {
    const built = sectionFromGraph(tab.name, tab.boxes, tab.links, { direction, legend: [...legend, ...added] });
    added.push(...built.newLegend);
    skipped += built.skipped;
    return built.section;
  });
  const notes = [...fixes];
  if (skipped) notes.push(`Left out ${skipped} repeated link${skipped === 1 ? "" : "s"}, or ones not between two components.`);
  return { name, sections, legend: added, fixes: notes };
}

/** The same checks as opening a file; anything they repair is reported too. */
function checked(result: ImportResult, legend: LegendEntry[]): ImportResult {
  const check: Diagram = {
    ...createBlankDiagram(result.name),
    legend: [...legend, ...result.legend],
    sections: result.sections,
    ...(result.layers?.length ? { layers: result.layers } : {}),
    ...(result.fields?.length ? { fields: result.fields } : {}),
  };
  let parsed: ReturnType<typeof parseDiagram>;
  try {
    parsed = parseDiagram(JSON.parse(JSON.stringify({ ...check, activeSectionId: result.sections[0].id })));
  } catch (problem) {
    // The only way an import fails these checks is by being bigger than a diagram may be: say by how much.
    if (problem instanceof DiagramFileError) {
      throw new ImportError(
        `That's too large to import: the most is ${MAX_SECTIONS} tabs (pages), and ${MAX_NODES.toLocaleString("en")} shapes and ${MAX_EDGES.toLocaleString("en")} connections on each. Split it up, or delete pages you don't need, and try again.`,
      );
    }
    throw problem;
  }
  const { diagram, fixes } = parsed;
  return { ...result, sections: diagram.sections, fixes: [...result.fixes, ...fixes] };
}

/** Reads a Visio drawing's bytes (see `parseVisio`), checked as an opened file is. */
export async function importVisioBytes(bytes: Uint8Array, fileName = "", legend: LegendEntry[] = []): Promise<ImportResult> {
  const visio = await parseVisio(bytes, legend);
  return checked({ name: baseName(fileName) || "Imported drawing", ...visio }, legend);
}

/** Imports a chosen file of any kind the importer reads: a Visio drawing by its bytes, anything else as text. */
export async function importDiagramFile(file: File, legend: LegendEntry[] = []): Promise<ImportResult> {
  if (isOldVisioFile(file.name)) {
    throw new ImportError(`"${file.name}" is in Visio's older format. Open it in Visio and use File › Save As › Visio Drawing (.vsdx), then import that.`);
  }
  if (isVisioFile(file.name)) {
    const problem = fileSizeProblem(file);
    if (problem) throw new ImportError(problem);
    return importVisioBytes(new Uint8Array(await file.arrayBuffer()), file.name, legend);
  }
  return importDiagramText(await readImportText(file), file.name, legend);
}

/** A new diagram holding an import, with the default legend plus any categories the import made. */
export function diagramFromImport(result: ImportResult): Diagram {
  const diagram = createBlankDiagram(result.name);
  return {
    ...diagram,
    legend: [...diagram.legend, ...result.legend],
    sections: result.sections,
    activeSectionId: result.sections[0].id,
    ...(result.layers?.length ? { layers: result.layers } : {}),
    ...(result.fields?.length ? { fields: result.fields } : {}),
  };
}
