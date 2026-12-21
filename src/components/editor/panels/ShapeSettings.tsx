"use client";

import { useId, useMemo, useState } from "react";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { isLocked } from "@/lib/diagram/features/layers";
import { suggestNodeAlt } from "@/lib/diagram/features/altText";
import type { DiagramNode } from "@/lib/diagram/types";
import { ACTION_BUTTON, FIELD, FIELD_LABEL, SwitchRow } from "./panelParts";
import { toast } from "@/lib/editor/toast";
import { otherPlaces } from "@/lib/diagram/features/linkedViews";
import { goTo } from "../canvas/canvasFocus";

/**
 * The details panel's controls for what Phase 3 added to every shape: locking it, the layer it's on, its alt text
 * and the diagram's own fields.
 */

/** Lock one shape or several (Visio's Protection): they can't be moved, resized, turned or deleted. */
export function LockSwitch({ ids }: { ids: string[] }) {
  const nodes = useDiagramStore((state) => getActiveSection(state.diagram).nodes);
  const layers = useDiagramStore((state) => state.diagram.layers);
  const chosen = nodes.filter((node) => ids.includes(node.id));
  if (!chosen.length) return null;
  const own = chosen.every((node) => node.locked);
  const byLayer = !own && chosen.some((node) => isLocked(node, layers) && !node.locked);
  return (
    <SwitchRow
      title={chosen.length > 1 ? "Lock all" : "Lock"}
      hint={byLayer ? "Its layer is locked too: unlock the layer to move it" : "Can't be moved, resized or deleted"}
      checked={own}
      onChange={(locked) => useDiagramStore.getState().setLocked(ids, locked)}
    />
  );
}

/** Which layer the shapes are on; "New layer…" adds one and puts them on it. */
export function LayerPicker({ ids }: { ids: string[] }) {
  const layers = useDiagramStore((state) => state.diagram.layers) ?? [];
  const nodes = useDiagramStore((state) => getActiveSection(state.diagram).nodes);
  const chosen = nodes.filter((node) => ids.includes(node.id));
  if (!chosen.length) return null;
  const current = new Set(chosen.map((node) => node.layer ?? ""));
  const value = current.size === 1 ? [...current][0] : "mixed";
  return (
    <label className={FIELD_LABEL}>
      Layer
      <select
        className={FIELD}
        value={value}
        onChange={(event) => {
          const store = useDiagramStore.getState();
          if (event.target.value === "new") {
            const id = store.addLayer();
            if (id) store.setNodesLayer(ids, id);
            else toast.info("A diagram can have up to 20 layers");
            return;
          }
          if (event.target.value !== "mixed") store.setNodesLayer(ids, event.target.value || undefined);
        }}
      >
        {value === "mixed" && <option value="mixed">Several layers</option>}
        <option value="">None</option>
        {layers.map((layer) => (
          <option key={layer.id} value={layer.id}>
            {layer.name}
            {layer.hidden ? " (hidden)" : ""}
            {layer.locked ? " (locked)" : ""}
          </option>
        ))}
        <option value="new">New layer…</option>
      </select>
    </label>
  );
}

/** Alt text for one container or component, with a sentence written from the diagram to start from. */
export function AltTextField({ node }: { node: DiagramNode }) {
  const updateNodeDetails = useDiagramStore((state) => state.updateNodeDetails);
  const id = useId();
  // The button sits beside the label, not in it: in a label it would take the label's name from the text box.
  return (
    <div className={FIELD_LABEL}>
      <span className="flex items-center justify-between gap-2">
        <label htmlFor={id}>Alt text</label>
        <button
          type="button"
          className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
          title="Write alt text from its name, technology and connections (you can edit it)"
          onClick={() => {
            const view = getActiveSection(useDiagramStore.getState().diagram);
            updateNodeDetails(node.id, { alt: suggestNodeAlt(node, view.nodes, view.edges ?? []) });
          }}
        >
          Write it for me
        </button>
      </span>
      <textarea
        id={id}
        rows={2}
        className={`${FIELD} resize-y`}
        placeholder="What this shows, for someone who can't see it"
        value={node.data.alt ?? ""}
        onChange={(event) => updateNodeDetails(node.id, { alt: event.target.value })}
      />
      <span className="text-[11px] font-normal text-zinc-400">Read out by screen readers on the canvas, and put in the solution document.</span>
    </div>
  );
}

/** The diagram's own fields for one shape (or several at once, where a value is shown only if they share it). */
export function FieldsSection({ ids }: { ids: string[] }) {
  const fields = useDiagramStore((state) => state.diagram.fields) ?? [];
  const nodes = useDiagramStore((state) => getActiveSection(state.diagram).nodes);
  const chosen = nodes.filter((node) => ids.includes(node.id) && node.type !== "text");
  const [adding, setAdding] = useState<string | null>(null);
  if (!chosen.length) return null;
  const store = useDiagramStore.getState();

  function add() {
    const name = adding?.trim() ?? "";
    if (!name) {
      setAdding(null);
      return;
    }
    if (store.addField(name)) setAdding(null);
    else toast.info("That field already exists, or is one every component has (such as Owner)");
  }

  return (
    <div className={FIELD_LABEL}>
      <span className="flex items-center justify-between gap-2">
        Fields
        {adding === null && (
          <button
            type="button"
            className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
            title="Add a field every container and component can have, such as Cost, Version or SLA"
            onClick={() => setAdding("")}
          >
            Add field
          </button>
        )}
      </span>
      {fields.map((name) => {
        const values = new Set(chosen.map((node) => (node.data.kind === "text" ? "" : (node.data.fields?.[name] ?? ""))));
        const same = values.size === 1;
        return (
          <label key={name} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-2 font-normal">
            <span className="truncate text-zinc-500" title={name}>
              {name}
            </span>
            <input
              className={`${FIELD} py-1`}
              value={same ? [...values][0] : ""}
              placeholder={same ? "" : "Several values"}
              onChange={(event) => store.setNodeField(ids, name, event.target.value)}
            />
          </label>
        );
      })}
      {adding !== null && (
        <div className="flex gap-1.5">
          <input
            autoFocus
            className={`${FIELD} min-w-0 flex-1 py-1`}
            placeholder="Field name, e.g. Cost"
            aria-label="New field name"
            value={adding}
            onChange={(event) => setAdding(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") add();
              if (event.key === "Escape") setAdding(null);
            }}
          />
          <button type="button" className={ACTION_BUTTON} onClick={add}>
            Add
          </button>
        </div>
      )}
      {!fields.length && adding === null && (
        <span className="text-[11px] font-normal text-zinc-400">Your own details, such as Cost or Version: fill them here or from a spreadsheet.</span>
      )}
    </div>
  );
}

/**
 * One component in many views: puts the selected components on another tab as linked copies, which keep the same name,
 * category, icon and details as these wherever either is changed.
 */
export function ShowOnTab({ ids }: { ids: string[] }) {
  const sections = useDiagramStore((state) => state.diagram.sections);
  const activeId = useDiagramStore((state) => state.diagram.activeSectionId);
  const inDesign = useDiagramStore((state) => !!getActiveSection(state.diagram).parent);
  const targets = sections.filter((section) => section.kind !== "sequence" && (section.id !== activeId || inDesign));
  if (!targets.length) return null;
  return (
    <label className={FIELD_LABEL}>
      Show on another tab
      <select
        className={FIELD}
        value=""
        onChange={(event) => {
          const target = sections.find((section) => section.id === event.target.value);
          if (!target) return;
          const { added, already } = useDiagramStore.getState().showOnTab(ids, target.id);
          if (added) {
            toast.success(`Shown on ${target.name}`, {
              description: "The copies stay linked: change the name or details in any view and the others follow.",
              action: { label: "Go there", onClick: () => useDiagramStore.getState().setActiveSection(target.id) },
            });
          } else if (already) toast.info(`${target.name} already shows ${already === 1 ? "it" : "them"}`);
        }}
      >
        <option value="">Choose a tab…</option>
        {targets.map((section) => (
          <option key={section.id} value={section.id}>
            {section.name}
          </option>
        ))}
      </select>
      <span className="text-[11px] font-normal text-zinc-400">One component, many views: the copy is linked to this one.</span>
    </label>
  );
}

/** Where else this component is shown, to go there, and a way to make this copy stand on its own. */
export function LinkedViews({ node }: { node: DiagramNode }) {
  const sections = useDiagramStore((state) => state.diagram.sections);
  const places = useMemo(() => otherPlaces({ sections }, node), [sections, node]);
  if (!places.length) return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-blue-200 bg-blue-50/60 p-3 text-xs dark:border-blue-900 dark:bg-blue-950/30">
      <span className="font-medium text-zinc-700 dark:text-zinc-200">
        Also shown in {places.length} other view{places.length === 1 ? "" : "s"}
      </span>
      <ul className="flex flex-col gap-0.5">
        {places.map((place) => (
          <li key={`${place.sectionId}:${place.detailId ?? ""}:${place.node.id}`}>
            <button
              type="button"
              className="text-left text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
              onClick={() => goTo({ sectionId: place.sectionId, detailId: place.detailId, kind: "node", id: place.node.id })}
            >
              {place.where}
            </button>
          </li>
        ))}
      </ul>
      <span className="text-zinc-500">Its name, category, icon and details are the same in all of them.</span>
      <button type="button" className={`${ACTION_BUTTON} self-start`} onClick={() => useDiagramStore.getState().unlinkNodes([node.id])}>
        Unlink this copy
      </button>
    </div>
  );
}
