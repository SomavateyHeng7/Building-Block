import { useDiagramStore } from "@/lib/diagram/store";
import { ImportError, importDiagramFile, isImportable, type ImportResult } from "@/lib/diagram/import/importFile";
import { toast } from "@/lib/editor/toast";
import { describeImport } from "../dialogs/ImportDialog";

/** Adds an import to the open diagram as new tabs (one undo step) and says what came in. */
export function addImportAsTabs(result: ImportResult): void {
  useDiagramStore.getState().addImportedSections(result.sections, result.legend, { layers: result.layers, fields: result.fields });
  const { title, details } = describeImport(result);
  toast.success(title, { description: "Added after the other tabs. Undo removes them again.", details });
}

/** Imports a file dropped on the editor (Visio, draw.io, Mermaid, Terraform, CSV) as new tabs, or says why it can't. */
export async function importDroppedFile(file: File): Promise<void> {
  if (!isImportable(file.name)) {
    toast.info(`"${file.name}" can't be added here`, {
      description: "Drop a Visio (.vsdx), draw.io, Mermaid, Terraform or CSV file to add it as tabs. To open a saved diagram, use Open.",
    });
    return;
  }
  try {
    addImportAsTabs(await importDiagramFile(file, useDiagramStore.getState().diagram.legend));
  } catch (problem) {
    toast.error(`Couldn't import "${file.name}"`, {
      description: problem instanceof ImportError ? problem.message : "Check it's a Visio (.vsdx) or draw.io file, Mermaid, Terraform (.tf) or a CSV list.",
    });
  }
}
