"use client";

import { toast } from "@/lib/editor/toast";
import { layOutThoroughly } from "../shared/thoroughLayout";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { isSequenceSection } from "@/lib/diagram/factory";
import { prepareSearch, searchDiagram } from "@/lib/diagram/features/search";
import { lockedIds } from "@/lib/diagram/features/layers";
import { goTo } from "../canvas/canvasFocus";
import { setCanvasPrefs, useCanvasPrefs } from "../shared/canvasPrefs";
import { matchScore, registeredCommands, type Command, type CommandGroup } from "../shared/commands";
import { requestDelete } from "../shared/deletePrompt";
import { useDialogFocus } from "../shared/useDialogFocus";

const GROUP_ORDER: (CommandGroup | "Go to")[] = ["Go to", "File", "Edit", "Insert", "Arrange", "View", "Present", "Help"];
const MAX_SHOWN = 60;

interface Option {
  id: string;
  label: string;
  group: CommandGroup | "Go to";
  keys?: string;
  /** Under the label: where a component is, say. */
  detail?: string;
  score: number;
  run: () => void;
}

/** Commands that only need the diagram store, so they're there whatever is on screen. */
function storeCommands(mod: string): Command[] {
  const store = useDiagramStore.getState();
  const section = getActiveSection(store.diagram);
  const sequence = isSequenceSection(section);
  const selected = store.selectedNodeIds;
  const locked = lockedIds(section.nodes, store.diagram.layers);
  const anyLocked = selected.some((id) => locked.has(id));
  const prefs = useCanvasPrefs.getState();
  const commands: Command[] = [
    { id: "undo", label: "Undo", group: "Edit", keys: `${mod}Z`, edits: true, run: store.undo },
    { id: "redo", label: "Redo", group: "Edit", keys: `${mod}⇧Z`, edits: true, run: store.redo },
    { id: "add-tab", label: "Add a tab", group: "Insert", words: "page section new", edits: true, run: () => store.addSection() },
    { id: "add-sequence", label: "Add a sequence diagram tab", group: "Insert", words: "page section new", edits: true, run: () => store.addSection(undefined, "sequence") },
  ];
  if (!sequence) {
    commands.push(
      { id: "select-all", label: "Select all", group: "Edit", keys: `${mod}A`, run: store.selectAll },
      { id: "tidy-lr", label: "Tidy left to right", group: "Arrange", words: "layout arrange auto", edits: true, run: () => store.tidyDiagram("LR") },
      { id: "tidy-tb", label: "Tidy top to bottom", group: "Arrange", words: "layout arrange auto", edits: true, run: () => store.tidyDiagram("TB") },
      { id: "elk-lr", label: "Thorough layout left to right", group: "Arrange", words: "elk layout arrange auto crossings", edits: true, run: () => void layOutThoroughly("LR") },
      { id: "elk-tb", label: "Thorough layout top to bottom", group: "Arrange", words: "elk layout arrange auto crossings", edits: true, run: () => void layOutThoroughly("TB") },
      { id: "number-flow", label: "Number connections in flow order", group: "Arrange", words: "steps sequence", edits: true, run: store.numberConnectionsInFlowOrder },
      { id: "show-tech", label: store.diagram.showTechnology === false ? "Show technology under names" : "Hide technology under names", group: "View", edits: true, run: () => store.setShowTechnology(store.diagram.showTechnology === false) },
      { id: "grid", label: prefs.grid === "off" ? "Show the grid" : "Hide the grid", group: "View", run: () => setCanvasPrefs({ grid: prefs.grid === "off" ? "dots" : "off" }) },
      { id: "snap-grid", label: prefs.snapToGrid ? "Stop snapping to the grid" : "Snap to the grid", group: "View", run: () => setCanvasPrefs({ snapToGrid: !prefs.snapToGrid }) },
      { id: "rulers", label: prefs.rulers ? "Hide the rulers" : "Show the rulers", group: "View", words: "guides", run: () => setCanvasPrefs({ rulers: !prefs.rulers }) },
    );
  }
  if (!sequence && selected.length) {
    commands.push(
      { id: "duplicate", label: "Duplicate the selection", group: "Edit", keys: `${mod}D`, edits: true, run: store.duplicateSelection },
      { id: "delete", label: "Delete the selection", group: "Edit", keys: "Delete", words: "remove", edits: true, run: () => requestDelete(selected) },
      { id: "lock", label: anyLocked ? "Unlock the selection" : "Lock the selection", group: "Arrange", words: "protect", edits: true, run: () => store.setLocked(selected, !anyLocked) },
    );
    // One component, many views: put the selected components on another tab too, linked.
    if (section.nodes.some((node) => selected.includes(node.id) && node.type === "block")) {
      for (const tab of store.diagram.sections) {
        if (tab.kind === "sequence" || (tab.id === section.id && !section.parent)) continue;
        commands.push({
          id: `show-on:${tab.id}`,
          label: `Show the selection on “${tab.name}” too`,
          group: "Edit",
          words: "link view copy tab another",
          edits: true,
          run: () => {
            const { added } = useDiagramStore.getState().showOnTab(selected, tab.id);
            if (added) toast.success(`Shown on ${tab.name}`, { action: { label: "Go there", onClick: () => useDiagramStore.getState().setActiveSection(tab.id) } });
          },
        });
      }
    }
    if (selected.length > 1) {
      commands.push(
        { id: "group", label: "Group in a container", group: "Arrange", keys: `${mod}G`, edits: true, run: () => store.groupNodes(selected) },
        { id: "tidy-selection-lr", label: "Tidy the selection left to right", group: "Arrange", words: "layout", edits: true, run: () => store.tidySelection("LR") },
        { id: "tidy-selection-tb", label: "Tidy the selection top to bottom", group: "Arrange", words: "layout", edits: true, run: () => store.tidySelection("TB") },
      );
    }
  }
  return commands;
}

/**
 * Ctrl/⌘+K: one box to run any command or go to any tab or component by typing part of its name. Arrow keys move,
 * Enter runs, Esc closes. In view mode and while presenting, commands that would change the diagram aren't offered.
 */
export default function CommandPalette({ onClose, readOnly }: { onClose: () => void; readOnly: boolean }) {
  const dialog = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useDialogFocus(dialog);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const diagram = useDiagramStore((state) => state.diagram);
  const mod = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
  // Read once, as the palette opens: they describe the editor as it was when it was called up.
  const [commands] = useState(() => [...registeredCommands(), ...storeCommands(mod)].filter((command) => !(readOnly && command.edits)));

  const options = useMemo(() => {
    const found: Option[] = [];
    for (const command of commands) {
      const score = matchScore(command.label, query, `${command.group} ${command.words ?? ""}`);
      if (score) found.push({ ...command, score });
    }
    // Tabs are found by name; with something typed, components, containers and connections too.
    for (const section of diagram.sections) {
      const score = matchScore(section.name, query, "tab page go");
      if (score && section.id !== diagram.activeSectionId) {
        found.push({ id: `tab:${section.id}`, label: section.name, group: "Go to", detail: "Tab", score: score - 5, run: () => useDiagramStore.getState().setActiveSection(section.id) });
      }
    }
    if (query.trim().length > 1) {
      prepareSearch(diagram);
      for (const result of searchDiagram(diagram, query, 12)) {
        if (result.kind === "message" || result.kind === "note") continue;
        found.push({
          id: `item:${result.sectionId}:${result.id}`,
          label: result.label,
          group: "Go to",
          detail: result.match ? `${result.where} · ${result.match}` : result.where,
          score: 30,
          run: () =>
            goTo({
              sectionId: result.sectionId,
              detailId: result.detailId,
              kind: result.kind === "connection" ? "edge" : result.kind === "participant" ? "sequence" : "node",
              id: result.id,
            }),
        });
      }
    }
    const rank = (group: Option["group"]) => GROUP_ORDER.indexOf(group);
    return found
      .sort((a, b) => (query.trim() ? b.score - a.score : 0) || rank(a.group) - rank(b.group))
      .slice(0, MAX_SHOWN);
  }, [commands, diagram, query]);

  const current = Math.min(active, Math.max(0, options.length - 1));

  function run(option: Option | undefined) {
    if (!option) return;
    onClose();
    // After the palette has gone, so focus and any dialog the command opens aren't caught up in it closing.
    requestAnimationFrame(() => option.run());
  }

  function move(to: number) {
    const next = (to + options.length) % Math.max(1, options.length);
    setActive(next);
    list.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView?.({ block: "nearest" });
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown") move(current + 1);
    else if (event.key === "ArrowUp") move(current - 1);
    else if (event.key === "Home" && event.ctrlKey) move(0);
    else if (event.key === "End" && event.ctrlKey) move(options.length - 1);
    else if (event.key === "Enter") run(options[current]);
    else if (event.key === "Escape") onClose();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-2 pt-[12vh] sm:p-4 sm:pt-[12vh]" onClick={onClose}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="flex max-h-[70dvh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="command-list"
          aria-activedescendant={options.length ? `command-${current}` : undefined}
          aria-autocomplete="list"
          aria-label="Type a command, or the name of a tab or component"
          placeholder="Type a command, or a tab or component to go to…"
          className="w-full border-b border-zinc-200 bg-transparent px-4 py-3 text-sm outline-none placeholder:text-zinc-400 dark:border-zinc-800"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
        />
        <ul ref={list} id="command-list" role="listbox" aria-label="Commands" className="overflow-y-auto p-1.5">
          {options.map((option, index) => {
            const heading = index === 0 || options[index - 1].group !== option.group ? option.group : null;
            return (
              <li key={option.id} role="presentation">
                {heading && !query.trim() && (
                  <div role="presentation" className="px-2.5 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                    {heading}
                  </div>
                )}
                <div
                  id={`command-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={index === current}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-sm ${index === current ? "bg-blue-50 text-blue-900 dark:bg-blue-950 dark:text-blue-100" : ""}`}
                  onMouseMove={() => index !== current && setActive(index)}
                  onClick={() => run(option)}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{option.label}</span>
                    {option.detail && <span className="block truncate text-xs text-zinc-500">{option.detail}</span>}
                  </span>
                  <span className="shrink-0 text-[11px] text-zinc-500">
                    {option.keys ?? (query.trim() ? option.group : "")}
                  </span>
                </div>
              </li>
            );
          })}
          {!options.length && <li className="px-2.5 py-6 text-center text-sm text-zinc-500">Nothing matches “{query}”.</li>}
        </ul>
        <p className="border-t border-zinc-200 px-4 py-2 text-[11px] text-zinc-500 dark:border-zinc-800">
          ↑ ↓ to move · Enter to run · Esc to close
        </p>
      </div>
    </div>
  );
}
