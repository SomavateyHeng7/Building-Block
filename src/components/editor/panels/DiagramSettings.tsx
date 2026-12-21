"use client";

import { useId, useRef, useState } from "react";
import { everyNode, getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { layerCounts } from "@/lib/diagram/features/layers";
import { suggestTabAlt } from "@/lib/diagram/features/altText";
import { componentsCsv } from "@/lib/diagram/export/export";
import { downloadBlob, fileBaseName } from "@/lib/diagram/persistence/file";
import { toast } from "@/lib/editor/toast";
import { GRID_SIZES, setCanvasPrefs, useCanvasPrefs, type GridLook } from "../shared/canvasPrefs";
import { Icon } from "../shared/Icon";
import { ACTION_BUTTON, FIELD, FIELD_LABEL, SwitchRow } from "./panelParts";

/** The details panel's tab-wide settings (shown when nothing is selected) that Phase 3 added. */

const GRID_LOOKS: { value: GridLook; label: string }[] = [
  { value: "dots", label: "Dots" },
  { value: "lines", label: "Lines" },
  { value: "off", label: "Off" },
];

/** Grid, snapping to it, rulers and guides: how the canvas is shown on this device. */
export function CanvasViewSection() {
  const prefs = useCanvasPrefs();
  const guides = useDiagramStore((state) => getActiveSection(state.diagram).guides);
  const guideCount = (guides?.x?.length ?? 0) + (guides?.y?.length ?? 0);
  return (
    <div className={FIELD_LABEL}>
      Grid and rulers
      <div className="flex items-center gap-2">
        <div role="radiogroup" aria-label="Grid" className="flex flex-1 rounded-md border border-zinc-300 p-0.5 dark:border-zinc-700">
          {GRID_LOOKS.map((look) => (
            <button
              key={look.value}
              type="button"
              role="radio"
              aria-checked={prefs.grid === look.value}
              onClick={() => setCanvasPrefs({ grid: look.value })}
              className={`flex-1 rounded px-2 py-1 text-xs ${
                prefs.grid === look.value ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              }`}
            >
              {look.label}
            </button>
          ))}
        </div>
        <select
          aria-label="Grid size"
          title="Space between grid lines, in pixels"
          className={`${FIELD} w-20 py-1`}
          value={prefs.gridSize}
          onChange={(event) => setCanvasPrefs({ gridSize: Number(event.target.value) })}
        >
          {GRID_SIZES.map((size) => (
            <option key={size} value={size}>
              {size} px
            </option>
          ))}
        </select>
      </div>
      <SwitchRow
        title="Snap to grid"
        hint="Dragged boxes land on the grid (hold Alt to move freely)"
        checked={prefs.snapToGrid}
        onChange={(snapToGrid) => setCanvasPrefs({ snapToGrid })}
      />
      <SwitchRow
        title="Rulers"
        hint="Drag from a ruler for a guide that boxes snap to"
        checked={prefs.rulers}
        onChange={(rulers) => setCanvasPrefs({ rulers })}
      />
      {guideCount > 0 && (
        <button
          type="button"
          className={`${ACTION_BUTTON} self-start`}
          title="Remove every guide on this canvas (one undo step)"
          onClick={() => useDiagramStore.getState().setGuides({})}
        >
          Clear {guideCount} guide{guideCount === 1 ? "" : "s"}
        </button>
      )}
    </div>
  );
}

/** The diagram's layers: rename, show or hide, lock or unlock, remove; and add one. */
export function LayersSection() {
  const layers = useDiagramStore((state) => state.diagram.layers) ?? [];
  const diagram = useDiagramStore((state) => state.diagram);
  const counts = layerCounts(everyNode(diagram));
  const store = useDiagramStore.getState();
  return (
    <div className={FIELD_LABEL}>
      <span className="flex items-center justify-between gap-2">
        Layers
        <button
          type="button"
          className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
          title="Add a layer: put shapes on it to show, hide or lock them together"
          onClick={() => !store.addLayer() && toast.info("A diagram can have up to 20 layers")}
        >
          Add layer
        </button>
      </span>
      {layers.length ? (
        <ul className="flex flex-col gap-1">
          {layers.map((layer) => (
            <li key={layer.id} className="flex items-center gap-1">
              <input
                className={`${FIELD} min-w-0 flex-1 py-1 ${layer.hidden ? "text-zinc-400" : ""}`}
                aria-label="Layer name"
                value={layer.name}
                onChange={(event) => store.updateLayer(layer.id, { name: event.target.value })}
              />
              <span className="w-6 text-center text-[11px] font-normal tabular-nums text-zinc-400" title={`${counts.get(layer.id) ?? 0} shapes on this layer`}>
                {counts.get(layer.id) ?? 0}
              </span>
              <button
                type="button"
                aria-pressed={!layer.hidden}
                aria-label={layer.hidden ? `Show ${layer.name}` : `Hide ${layer.name}`}
                title={layer.hidden ? "Hidden: not on the canvas or in pictures. Click to show" : "Shown. Click to hide it from the canvas and pictures"}
                className={`rounded-md border p-1 ${layer.hidden ? "border-zinc-300 text-zinc-400 dark:border-zinc-700" : "border-zinc-300 text-zinc-700 dark:border-zinc-700 dark:text-zinc-200"}`}
                onClick={() => store.updateLayer(layer.id, { hidden: !layer.hidden })}
              >
                <Icon name={layer.hidden ? "eye-off" : "eye"} className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-pressed={!!layer.locked}
                aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                title={layer.locked ? "Locked: its shapes can't be moved or deleted. Click to unlock" : "Click to lock every shape on it"}
                className={`rounded-md border p-1 ${layer.locked ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900" : "border-zinc-300 text-zinc-500 dark:border-zinc-700"}`}
                onClick={() => store.updateLayer(layer.id, { locked: !layer.locked })}
              >
                <Icon name="lock" className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Remove layer ${layer.name}`}
                title="Remove the layer; its shapes stay, on no layer"
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-600 dark:hover:bg-zinc-800"
                onClick={() => store.removeLayer(layer.id)}
              >
                <Icon name="x" className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <span className="text-[11px] font-normal text-zinc-400">
          Put shapes on layers such as Network or Security to show, hide or lock them together. Select shapes and pick a layer in their details.
        </span>
      )}
    </div>
  );
}

/** The diagram's own fields: rename or remove them, and fill them for many components from a spreadsheet. */
export function FieldsManager() {
  const fields = useDiagramStore((state) => state.diagram.fields) ?? [];
  const input = useRef<HTMLInputElement>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const store = useDiagramStore.getState();

  async function readCsv(file: File) {
    if (file.size > 2_000_000) {
      toast.error("That file is too big: CSV files up to 2 MB can be read");
      return;
    }
    const result = store.fillFieldsFromCsv(await file.text());
    if (result.problem) {
      toast.error(result.problem);
      return;
    }
    const missing = result.unmatched.length
      ? ` ${result.unmatched.length} row${result.unmatched.length === 1 ? "" : "s"} matched no component: ${result.unmatched.slice(0, 3).join(", ")}${result.unmatched.length > 3 ? "…" : ""}.`
      : "";
    const added = result.addedFields.length ? ` Added field${result.addedFields.length === 1 ? "" : "s"} ${result.addedFields.join(", ")}.` : "";
    if (result.updated) toast.success(`Filled in ${result.updated} item${result.updated === 1 ? "" : "s"}.${added}${missing}`);
    else toast.info(`Nothing matched by name.${missing}`);
  }

  return (
    <div className={FIELD_LABEL}>
      Fields
      {fields.map((name) => (
        <div key={name} className="flex items-center gap-1">
          <input
            className={`${FIELD} min-w-0 flex-1 py-1`}
            aria-label={`Rename field ${name}`}
            value={names[name] ?? name}
            onChange={(event) => setNames({ ...names, [name]: event.target.value })}
            onBlur={(event) => {
              if (!store.renameField(name, event.target.value)) toast.info("That name is empty or already taken");
              setNames((current) => {
                const next = { ...current };
                delete next[name];
                return next;
              });
            }}
            onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
          />
          <button
            type="button"
            aria-label={`Remove field ${name}`}
            title="Remove the field and its values from every shape"
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-600 dark:hover:bg-zinc-800"
            onClick={() => store.removeField(name)}
          >
            <Icon name="x" className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          className={ACTION_BUTTON}
          title="Read a CSV with a Name column: the other columns (Owner, Cost…) fill in each component of that name"
          onClick={() => input.current?.click()}
        >
          Fill from CSV…
        </button>
        <button
          type="button"
          className={ACTION_BUTTON}
          title="Download every container and component with their details and fields, to edit in a spreadsheet and read back"
          onClick={() => {
            const diagram = useDiagramStore.getState().diagram;
            downloadBlob(componentsCsv(diagram), `${fileBaseName(diagram.name)}-components.csv`);
          }}
        >
          Download CSV
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void readCsv(file);
        }}
      />
      <span className="text-[11px] font-normal text-zinc-400">
        Download the list, fill in columns such as Owner or Cost in a spreadsheet, and read it back: rows match components by name.
      </span>
    </div>
  );
}

/** Alt text for the whole tab, with a description written from what's on it to start from. */
export function TabAltText() {
  const section = useDiagramStore((state) => getActiveSection(state.diagram));
  const id = useId();
  if (section.parent) return null;
  const store = useDiagramStore.getState();
  return (
    <div className={FIELD_LABEL}>
      <span className="flex items-center justify-between gap-2">
        <label htmlFor={id}>Alt text for this tab</label>
        <button
          type="button"
          className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
          title="Describe the tab from what's on it (you can edit it)"
          onClick={() => store.setSectionAlt(suggestTabAlt(section))}
          disabled={!section.nodes.length}
        >
          Write it for me
        </button>
      </span>
      <textarea
        id={id}
        rows={3}
        className={`${FIELD} resize-y`}
        placeholder="What the diagram shows, for someone who can't see it"
        value={section.alt ?? ""}
        onChange={(event) => store.setSectionAlt(event.target.value)}
      />
      <span className="text-[11px] font-normal text-zinc-400">Put in SVG, PDF, web page and solution document exports.</span>
    </div>
  );
}
