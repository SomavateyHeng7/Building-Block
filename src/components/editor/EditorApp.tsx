"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReactFlowProvider } from "@xyflow/react";
import Canvas from "./canvas/Canvas";
import SequenceCanvas from "./sequence/SequenceCanvas";
import SequenceCode, { useSequenceCode } from "./sequence/SequenceCode";
import { findSequenceItem, selectSequenceItem, useSequenceSelection } from "./sequence/sequenceSelection";
import { moveParticipant, moveStep, removeParticipant, removeStep } from "@/lib/diagram/sequence/sequence";
import { isSequenceSection } from "@/lib/diagram/factory";
import Toolbar from "./Toolbar";
import Sidebar from "./Sidebar";
import PropertiesPanel from "./panels/PropertiesPanel";
import LegendPanel from "./panels/LegendPanel";
import SectionTabs from "./SectionTabs";
import DetailBar from "./panels/DetailBar";
import CompareBar from "./dialogs/CompareBar";
import SearchDialog from "./dialogs/SearchDialog";
import ShortcutsHelp from "./dialogs/ShortcutsHelp";
import CommandPalette from "./dialogs/CommandPalette";
import { useRegisterCommands } from "./shared/commands";
import Announcer from "./shared/Announcer";
import DeleteContainerDialog from "./dialogs/DeleteContainerDialog";
import { ungroup } from "./shared/deletePrompt";
import { startEditingEdge } from "./canvas/edges/edgeEditing";
import { requestRename } from "./canvas/nodes/renameRequest";
import PresentBar from "./PresentBar";
import { presentStep, presentTab, setPresentingFlow, startPresenting, stopPresenting, usePresentation } from "./shared/presentation";
import { useDetailsRequest } from "./shared/detailsPanel";
import { Icon } from "./shared/Icon";
import PanelToggle from "./panels/PanelToggle";
import { useDocumentTitle } from "./shared/documentTitle";
import { EDITOR_TITLE, editorTitle } from "@/lib/editor/editorTitle";
import ViewSheet from "./canvas/ViewSheet";
import { ReadOnlyContext, useMediaQuery } from "./shared/viewMode";
import { getActiveSection, hasCopiedStyle, notePointerDown, notePointerUp, useDiagramStore } from "@/lib/diagram/store";
import { nextSlotInContainer, nudgeNodes } from "@/lib/diagram/layout/layout";
import { saveDiagramToFile, supportsFilePicker, useFileStore, useIsDirty } from "@/lib/diagram/persistence/file";
import { clearRecoveryCopy, isRecoveryEnabled, markLostUnsaved, useRecoveryEnabled, writeRecoveryCopy } from "@/lib/diagram/persistence/recovery";
import { toast } from "@/lib/editor/toast";
import { importDroppedFile } from "./shared/importAsTabs";

/** Wait this long after the last edit before writing to the open file. */
const AUTOSAVE_DELAY_MS = 1000;
/** How long changes can sit unsaved, in a browser that can't autosave, before we remind people to download. */
const DOWNLOAD_REMINDER_MS = 5 * 60_000;
/** Wait this long after the last edit before updating the recovery copy (when it's turned on). */
const RECOVERY_DELAY_MS = 500;

/** Which side panels are collapsed on wide screens; remembered per browser, like the theme. */
type HiddenPanels = { palette: boolean; properties: boolean };
const PANELS_KEY = "bb:panels";

function readHiddenPanels(): HiddenPanels {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PANELS_KEY) ?? "{}");
    return { palette: saved.palette === true, properties: saved.properties === true };
  } catch {
    return { palette: false, properties: false };
  }
}

const CANVAS_BUTTON =
  "inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white/95 px-3 py-1.5 text-sm font-medium shadow-sm backdrop-blur aria-expanded:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950/95 dark:aria-expanded:bg-zinc-800";
/** What's left of a collapsed panel on wide screens: a strip with the button to open it again. */
const RAIL = "hidden w-10 shrink-0 flex-col items-center bg-white py-2 dark:bg-zinc-950 lg:flex";

export default function EditorApp() {
  const router = useRouter();
  const diagram = useDiagramStore((state) => state.diagram);
  const sequenceTab = isSequenceSection(getActiveSection(diagram));
  const opened = useFileStore((state) => state.opened);
  const handle = useFileStore((state) => state.handle);
  const saving = useFileStore((state) => state.saving);
  const saveFailed = useFileStore((state) => state.error);
  const dirty = useIsDirty();
  useDocumentTitle(opened ? editorTitle(diagram.name, dirty) : EDITOR_TITLE);
  const [helpOpen, setHelpOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState<false | "find" | "replace">(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Below the lg breakpoint the palette and properties panels are drawers over the canvas.
  const [drawer, setDrawer] = useState<"palette" | "properties" | null>(null);
  // On wide screens the panels sit beside the canvas and can be collapsed to give it more room.
  const [hidden, setHidden] = useState<HiddenPanels>(readHiddenPanels);
  // Phones open in view mode (reading a diagram); anyone can switch. Wide screens always edit.
  const phone = useMediaQuery("(max-width: 767px)", false);
  const wide = useMediaQuery("(min-width: 1024px)", true);
  const [mode, setMode] = useState<"view" | "edit" | null>(null);
  const presenting = usePresentation((state) => state.presenting);
  // Presenting is looking only, whatever the screen.
  const readOnly = presenting || (!wide && (mode ?? (phone ? "view" : "edit")) === "view");
  const [legendOpen, setLegendOpen] = useState(false);
  // The keyboard handler is set up once, so it reads the mode from here.
  const readOnlyRef = useRef(readOnly);
  useEffect(() => {
    readOnlyRef.current = readOnly;
  }, [readOnly]);

  // Undo history groups a drag by the press it's made with (see `commit` in the store), not by time alone.
  useEffect(() => {
    window.addEventListener("pointerdown", notePointerDown, true);
    window.addEventListener("pointerup", notePointerUp, true);
    window.addEventListener("pointercancel", notePointerUp, true);
    return () => {
      window.removeEventListener("pointerdown", notePointerDown, true);
      window.removeEventListener("pointerup", notePointerUp, true);
      window.removeEventListener("pointercancel", notePointerUp, true);
    };
  }, []);

  function switchMode(next: "view" | "edit") {
    setMode(next);
    setDrawer(null);
    setLegendOpen(false);
  }

  /** Collapses or expands a panel on wide screens; without `hide`, toggles it. */
  function togglePanel(panel: keyof HiddenPanels, hide?: boolean) {
    setHidden((current) => {
      if (current[panel] === hide) return current;
      const next = { ...current, [panel]: !current[panel] };
      try {
        window.localStorage.setItem(PANELS_KEY, JSON.stringify(next));
      } catch {
        // The choice just isn't remembered.
      }
      return next;
    });
  }
  const mod = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
  useRegisterCommands("editor", [
    { id: "find", label: "Find in diagram…", group: "Edit", keys: `${mod}F`, words: "search", run: () => setSearchOpen("find") },
    { id: "replace", label: "Replace…", group: "Edit", keys: "Ctrl+H", words: "find rename", edits: true, run: () => setSearchOpen("replace") },
    { id: "present", label: "Present", group: "Present", keys: "F5", words: "slideshow full screen", run: startPresenting },
    { id: "shortcuts", label: "Keyboard shortcuts", group: "Help", keys: "?", words: "keys help", run: () => setHelpOpen(true) },
    ...(wide
      ? [
          { id: "toggle-palette", label: hidden.palette ? "Show the shapes panel" : "Hide the shapes panel", group: "View" as const, words: "palette sidebar", run: () => togglePanel("palette") },
          { id: "toggle-details", label: hidden.properties ? "Show the details panel" : "Hide the details panel", group: "View" as const, words: "properties", run: () => togglePanel("properties") },
        ]
      : []),
  ]);


  // Something on the canvas (the note badge) asked for the details panel: open its drawer or expand it,
  // then focus the field it named once the panel has rendered.
  const wideRef = useRef(wide);
  useEffect(() => {
    wideRef.current = wide;
  }, [wide]);
  useEffect(
    () =>
      useDetailsRequest.subscribe(({ request }) => {
        if (!request) return;
        useDetailsRequest.setState({ request: null });
        if (wideRef.current) togglePanel("properties", false);
        else setDrawer("properties");
        if (request.focusId) {
          const id = request.focusId;
          requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(id)?.focus()));
        }
      }),
    [],
  );

  // Something on a sequence sheet asked for the code: show the panel (SequenceCode puts the cursor in it).
  useEffect(
    () =>
      useSequenceCode.subscribe(() => {
        if (wideRef.current) togglePanel("palette", false);
        else setDrawer("palette");
      }),
    [],
  );

  // Leaving full screen (the browser's own Esc, or its button) ends the presentation too.
  useEffect(() => {
    let wasFullscreen = false;
    function handleChange() {
      if (document.fullscreenElement) wasFullscreen = true;
      else if (wasFullscreen) {
        wasFullscreen = false;
        stopPresenting();
      }
    }
    document.addEventListener("fullscreenchange", handleChange);
    return () => document.removeEventListener("fullscreenchange", handleChange);
  }, []);

  // The diagram lives only in memory, so a fresh load (or a direct link) has nothing to edit yet.
  useEffect(() => {
    if (!opened) router.replace("/diagrams");
  }, [opened, router]);

  // Editing shortcuts. Text fields keep their native behaviour (text undo, copy/paste, select all).
  // Delete/Backspace is handled by React Flow on the canvas.
  useEffect(() => {
    const NUDGE: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };

    function handleKeyDown(event: KeyboardEvent) {
      // Presenting: the keys move between tabs and leave; nothing else (it's read-only, and the editor is hidden).
      if (usePresentation.getState().presenting) {
        // Forward and back go a connection at a time when presenting flow by flow, else a tab at a time.
        const step: Record<string, 1 | -1> = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, " ": 1, Enter: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1, Backspace: -1 };
        const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
        // Keys pressed on the presentation bar's own buttons do what the button says.
        const onButton = !!(event.target as HTMLElement | null)?.closest?.("button");
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") void saveDiagramToFile();
        else if (event.key === "Escape" || event.key === "F5") stopPresenting();
        else if (plain && (event.key === "Home" || event.key === "End")) presentTab(event.key === "Home" ? "first" : "last");
        else if (plain && event.key.toLowerCase() === "f" && !event.shiftKey) setPresentingFlow(!usePresentation.getState().flow);
        else if (plain && event.key in step && !(onButton && (event.key === " " || event.key === "Enter"))) presentStep(step[event.key]);
        else return;
        event.preventDefault();
        return;
      }
      // The command palette, from anywhere but another dialog (a text field too: Ctrl/⌘+K types nothing there).
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        if ((event.target as HTMLElement | null)?.closest?.("[role='dialog'], [role='alertdialog']")) return;
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      // F5 presents, as in Visio, instead of reloading the page (which would lose unsaved work).
      if (event.key === "F5" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        if (!(event.target as HTMLElement | null)?.closest?.("[role='dialog'], [role='alertdialog']")) startPresenting();
        return;
      }
      // Save works from anywhere, including text fields.
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveDiagramToFile({ saveAs: event.shiftKey });
        return;
      }
      if (event.defaultPrevented || event.altKey) return;
      const target = event.target as HTMLElement | null;
      // Buttons don't swallow shortcuts (Ctrl+Z right after clicking Undo should work); dialogs and menus do.
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='alertdialog'], [role='menu']")) return;
      // After that check, so Esc while typing in a drawer (say, cancelling a rename) leaves the drawer open.
      if (event.key === "Escape") setDrawer(null);

      // Finding things is reading, so it works in view mode too.
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setSearchOpen("find");
        return;
      }
      // Visio's Replace (Ctrl+H on every system: ⌘+H would hide the browser on a Mac). Changing things, so not in View.
      if (event.ctrlKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === "h" && !readOnlyRef.current) {
        event.preventDefault();
        setSearchOpen("replace");
        return;
      }

      // Into the selected component's internal design (L2); Esc comes back out. Navigation, so it works in View too.
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key === "Enter") {
        const store = useDiagramStore.getState();
        const section = getActiveSection(store.diagram);
        const selected =
          store.selectedNodeIds.length === 1 ? section.nodes.find((node) => node.id === store.selectedNodeIds[0]) : undefined;
        if (selected?.type === "block" && !section.parent && !isSequenceSection(section)) {
          event.preventDefault();
          store.openDetail(selected.id);
        }
        return;
      }

      // View mode only looks: Esc still clears the selection and leaves an internal design.
      if (readOnlyRef.current && event.key !== "Escape") return;

      const store = useDiagramStore.getState();
      const hasSelection = store.selectedNodeIds.length > 0;

      // A sequence tab has its own selection: arrows move it along, Delete removes it, Esc clears it.
      const sequence = getActiveSection(store.diagram).sequence;
      const item = findSequenceItem(sequence, useSequenceSelection.getState().id);
      if (item && !(event.metaKey || event.ctrlKey)) {
        const id = item.kind === "participant" ? item.participant.id : item.step.id;
        const [back, forward] = item.kind === "participant" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
        if (event.key === "Escape") selectSequenceItem(null);
        else if (readOnlyRef.current) return;
        else if (event.key === back || event.key === forward) {
          const to = item.index + (event.key === back ? -1 : 1);
          store.updateSequence((current) => (item.kind === "participant" ? moveParticipant(current, id, to) : moveStep(current, id, to)));
        } else if (event.key === "Delete" || event.key === "Backspace") {
          store.updateSequence((current) => (item.kind === "participant" ? removeParticipant(current, id) : removeStep(current, id)));
          selectSequenceItem(null);
        } else return;
        event.preventDefault();
        return;
      }

      if (!(event.metaKey || event.ctrlKey)) {
        const section = getActiveSection(store.diagram);
        const nudge = NUDGE[event.key];
        if (nudge && hasSelection) {
          // One pixel at a time; Shift for 10.
          const step = event.shiftKey ? 10 : 1;
          const nodes = nudgeNodes(section.nodes, store.selectedNodeIds, nudge[0] * step, nudge[1] * step);
          store.setActiveSectionNodes(nodes, { coalesceKey: `nudge:${store.selectedNodeIds.join(",")}` });
        } else if (event.key === "Escape") {
          // Esc clears the selection first; with nothing selected it goes back up from an internal design.
          // Going back selects the component it came from, so that isn't cleared straight after.
          if (!hasSelection && !store.selectedEdgeId && section.parent) store.closeDetail();
          else {
            store.setSelection([]);
            store.setSelectedEdge(null);
          }
        }
        else if (event.key === "?") setHelpOpen((open) => !open);
        else if (event.key === "F2") {
          // Visio's Edit text: the selected box's name (a text box's text), or the selected line's caption.
          if (store.selectedNodeIds.length === 1) requestRename(store.selectedNodeIds[0]);
          else if (store.selectedEdgeId && !hasSelection) startEditingEdge(store.selectedEdgeId);
          else return;
        }
        else if (event.key.toLowerCase() === "t" && !event.shiftKey) {
          // Like B: into the selected container, or the selected box's container.
          const selected =
            store.selectedNodeIds.length === 1 ? section.nodes.find((node) => node.id === store.selectedNodeIds[0]) : undefined;
          const containerId = selected?.type === "container" ? selected.id : selected?.parentId;
          const count = section.nodes.length;
          if (containerId) store.addText(nextSlotInContainer(section.nodes, containerId), undefined, containerId);
          else store.addText({ x: 80 + (count % 5) * 48, y: 80 + Math.floor(count / 5) * 48 });
        } else if (event.key === "Enter" && store.selectedEdgeId && !store.selectedNodeIds.length) {
          // Enter on a selected connection types its caption on the line, like double-clicking it.
          startEditingEdge(store.selectedEdgeId);
        } else if (event.key === "Enter" && store.selectedNodeIds.length === 1) {
          // Enter on a selected text box starts writing in it, like double-clicking.
          const node = section.nodes.find((candidate) => candidate.id === store.selectedNodeIds[0]);
          if (node?.type !== "text") return;
          document
            .querySelector(`.react-flow__node[data-id="${CSS.escape(node.id)}"] .bb-text-node`)
            ?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        } else if (event.key.toLowerCase() === "c" && !event.shiftKey) {
          const count = section.nodes.length;
          store.addContainer({ x: 80 + (count % 5) * 48, y: 80 + Math.floor(count / 5) * 48 });
        } else if (event.key.toLowerCase() === "b" && !event.shiftKey) {
          const selected =
            store.selectedNodeIds.length === 1
              ? section.nodes.find((node) => node.id === store.selectedNodeIds[0])
              : undefined;
          const containerId = selected?.type === "container" ? selected.id : selected?.parentId;
          const count = section.nodes.length;
          if (containerId) store.addBlock(nextSlotInContainer(section.nodes, containerId), containerId);
          else store.addBlock({ x: 80 + (count % 5) * 48, y: 80 + Math.floor(count / 5) * 48 });
        } else return;
        event.preventDefault();
        return;
      }

      const key = event.key.toLowerCase();
      // Bring to front / send to back. By the key, not the character: Shift turns "]" into "}" (or more on other layouts).
      if (event.shiftKey && (event.code === "BracketRight" || event.code === "BracketLeft")) {
        if (!hasSelection) return;
        event.preventDefault();
        store.restackSelection(event.code === "BracketRight" ? "front" : "back");
        return;
      }
      // Copy and paste a look (Visio's Format Painter, Office's Copy/Paste Formatting).
      if (event.shiftKey && (key === "c" || key === "v")) {
        event.preventDefault();
        if (key === "c") {
          if (store.copyStyle()) toast.info("Style copied", { description: "Select boxes or lines and press Ctrl/⌘+Shift+V to give them this look." });
          else toast.info("Select one box or line to copy its style");
        } else if (!hasCopiedStyle()) toast.info("Copy a style first", { description: "Select a box or line and press Ctrl/⌘+Shift+C." });
        else if (!store.pasteStyle()) toast.info("Nothing selected could take that style");
        return;
      }
      if (key === "z" && !event.shiftKey) store.undo();
      else if ((key === "z" && event.shiftKey) || key === "y") store.redo();
      else if (key === "c" && hasSelection) store.copySelection();
      else if (key === "x" && hasSelection) {
        // The copy includes a container's components, so they go with it.
        store.copySelection();
        store.deleteNodes(store.selectedNodeIds, { withContents: true });
      } else if (key === "g" && hasSelection) {
        if (event.shiftKey) ungroup(store.selectedNodeIds);
        else if (!store.groupNodes(store.selectedNodeIds)) toast.info("Select one or more components to group");
      } else if (key === "v") store.paste();
      else if (key === "d" && hasSelection) store.duplicateSelection();
      else if (key === "a") store.selectAll();
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // With a file to write to, keep it current, like draw.io's autosave to device.
  // Paused after a failed write (the toolbar says "Not saved") until a manual Save succeeds.
  useEffect(() => {
    if (!opened || !handle || !dirty || saving || saveFailed) return;
    const timeout = setTimeout(() => void saveDiagramToFile(), AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [opened, handle, dirty, diagram, saving, saveFailed]);

  // Browsers that can't write to a file never autosave, so remind people every few minutes while changes are unsaved.
  useEffect(() => {
    if (!opened || !dirty || supportsFilePicker()) return;
    const interval = setInterval(() => {
      toast.warning("You have unsaved changes", {
        description: "This browser can't autosave. Download the diagram to keep them.",
        action: { label: "Download", onClick: () => void saveDiagramToFile() },
      });
    }, DOWNLOAD_REMINDER_MS);
    return () => clearInterval(interval);
  }, [opened, dirty]);

  // With recovery copies on, unsaved changes are kept in the browser until saved; a clean diagram needs none.
  const recoveryOn = useRecoveryEnabled();
  useEffect(() => {
    if (!opened || !recoveryOn) return;
    if (!dirty) {
      clearRecoveryCopy(diagram.id);
      return;
    }
    const timeout = setTimeout(() => {
      if (!writeRecoveryCopy(diagram, useFileStore.getState().fileName)) {
        toast.warning("Couldn't keep a recovery copy", {
          description: "The browser's storage is full or blocked. Save to a file to keep your changes.",
        });
      }
    }, RECOVERY_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [opened, recoveryOn, dirty, diagram]);

  // A file dropped anywhere in the editor is imported as new tabs, never opened by the browser in place of the
  // editor (which would lose what isn't saved). Dragging from the palette carries no files, so is left alone.
  useEffect(() => {
    if (!opened) return;
    const carriesFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes("Files");
    function handleDragOver(event: DragEvent) {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = readOnlyRef.current ? "none" : "copy";
    }
    function handleDrop(event: DragEvent) {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      const file = event.dataTransfer?.files[0];
      // With a dialog open (a notice, or Import itself), a drop shouldn't change the diagram behind it.
      if (!file || document.querySelector('[aria-modal="true"]')) return;
      if (readOnlyRef.current) {
        toast.info("Switch to editing to import", { description: "Files can't be added while viewing or presenting." });
        return;
      }
      void importDroppedFile(file);
    }
    window.addEventListener("dragover", handleDragOver);
    window.addEventListener("drop", handleDrop);
    return () => {
      window.removeEventListener("dragover", handleDragOver);
      window.removeEventListener("drop", handleDrop);
    };
  }, [opened]);

  // Closing or reloading the tab would lose whatever isn't in a file yet: the browser asks first. If the person
  // goes ahead, the recovery copy (when on) is brought up to date that moment; without one, the start page is told
  // the changes are gone, so it can say so.
  useEffect(() => {
    if (!dirty) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    function handlePageHide() {
      const kept = isRecoveryEnabled() && writeRecoveryCopy(useDiagramStore.getState().diagram, useFileStore.getState().fileName);
      if (!kept) markLostUnsaved();
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [dirty]);

  if (!opened) {
    return (
      <div role="status" aria-label="Loading" className="flex h-dvh w-full items-center justify-center bg-zinc-100 text-sm text-zinc-500 dark:bg-zinc-900">
        <Link href="/diagrams" className="underline">
          Go to the start page
        </Link>
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      <ReadOnlyContext.Provider value={readOnly}>
      <div className="flex h-dvh w-full flex-col bg-zinc-100 pb-safe pt-safe px-safe dark:bg-zinc-900">
        {!presenting && (
          <>
            <Toolbar onShowShortcuts={() => setHelpOpen(true)} onSearch={() => setSearchOpen("find")} onPresent={startPresenting} />
            <SectionTabs />
            <DetailBar />
            <CompareBar />
          </>
        )}
        <Announcer />
        <main aria-label="Diagram editor" className="relative flex min-h-0 flex-1 overflow-hidden">
          {drawer && (
            <button
              type="button"
              aria-label="Close panel"
              tabIndex={-1}
              className="absolute inset-0 z-20 min-h-0 cursor-default bg-black/30 lg:hidden"
              onClick={() => setDrawer(null)}
            />
          )}
          {hidden.palette && !presenting && (
            <div className={`${RAIL} border-r border-zinc-200 dark:border-zinc-800`}>
              <PanelToggle
                side="left"
                expanded={false}
                label={sequenceTab ? "the Mermaid code" : "the components panel"}
                onClick={() => togglePanel("palette")}
              />
            </div>
          )}
          {/* Sequence tabs are written as Mermaid code, so the code takes the palette's place. */}
          {presenting ? null : sequenceTab ? (
            <SequenceCode
              onCollapse={() => togglePanel("palette")}
              className={`${drawer === "palette" ? "flex" : "hidden"} absolute inset-y-0 left-0 z-30 w-80 max-w-[85%] shadow-xl lg:relative lg:z-auto ${hidden.palette ? "lg:hidden" : "lg:flex"} lg:max-w-[calc(100%-320px)] lg:shrink-0 lg:shadow-none`}
            />
          ) : (
            <Sidebar
              onAdded={() => setDrawer(null)}
              onCollapse={() => togglePanel("palette")}
              className={`${drawer === "palette" ? "flex" : "hidden"} absolute inset-y-0 left-0 z-30 w-72 max-w-[85%] shadow-xl lg:static lg:z-auto ${hidden.palette ? "lg:hidden" : "lg:flex"} lg:w-60 lg:shrink-0 lg:shadow-none`}
            />
          )}
          <div className={`relative min-w-0 flex-1 overflow-hidden ${readOnly ? "bb-readonly" : ""}`}>
            {sequenceTab ? <SequenceCanvas /> : <Canvas />}
            {presenting && <PresentBar />}
            {/* On a sequence tab these sit below its toolbar. */}
            <div className={`absolute left-3 z-10 flex gap-2 lg:hidden ${presenting ? "!hidden" : ""} ${sequenceTab && !readOnly ? "top-14" : "top-3"}`}>
              {sequenceTab && (
                // The code panel, which reads in View too.
                <button
                  type="button"
                  aria-expanded={drawer === "palette"}
                  className={CANVAS_BUTTON}
                  onClick={() => setDrawer(drawer === "palette" ? null : "palette")}
                >
                  <Icon name="code" />
                  Code
                </button>
              )}
              {readOnly ? (
                <button type="button" className={CANVAS_BUTTON} onClick={() => switchMode("edit")}>
                  <Icon name="pencil" />
                  Edit
                </button>
              ) : (
                <>
                  {!sequenceTab && (
                      <button
                        type="button"
                        aria-expanded={drawer === "palette"}
                        className={CANVAS_BUTTON}
                        onClick={() => setDrawer(drawer === "palette" ? null : "palette")}
                      >
                        <Icon name="plus" />
                        Add
                      </button>
                  )}
                  <button type="button" title="View only: look around without moving anything" className={CANVAS_BUTTON} onClick={() => switchMode("view")}>
                    <Icon name="eye" />
                    <span className="sr-only sm:not-sr-only">View</span>
                  </button>
                </>
              )}
            </div>
            {/* A sequence tab is edited in its code, on the sheet or in the details panel; View has no panel there. */}
            {!(sequenceTab && readOnly) && !presenting && (
              <div className={`absolute right-3 z-10 flex gap-2 lg:hidden ${sequenceTab ? "top-14" : "top-3"}`}>
                {readOnly ? (
                  <button type="button" aria-expanded={legendOpen} className={CANVAS_BUTTON} onClick={() => setLegendOpen((open) => !open)}>
                    <Icon name="layers" />
                    Legend
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-expanded={drawer === "properties"}
                    className={CANVAS_BUTTON}
                    onClick={() => setDrawer(drawer === "properties" ? null : "properties")}
                  >
                    <Icon name="panel" />
                    <span className="hidden min-[380px]:inline">Details &amp; legend</span>
                    <span className="min-[380px]:hidden">Details</span>
                  </button>
                )}
              </div>
            )}
            {readOnly && !presenting && <ViewSheet legendOpen={legendOpen} onCloseLegend={() => setLegendOpen(false)} />}
          </div>
          {!(sequenceTab && readOnly) && !presenting && (
            <aside
              className={`${drawer === "properties" ? "flex" : "hidden"} absolute inset-y-0 right-0 z-30 w-80 max-w-[85%] flex-col overflow-y-auto border-l border-zinc-200 bg-white pr-safe shadow-xl lg:static lg:z-auto ${hidden.properties ? "lg:hidden" : "lg:flex"} lg:w-72 lg:shrink-0 lg:shadow-none dark:border-zinc-800 dark:bg-zinc-950`}
            >
              <PropertiesPanel
                headerAction={<PanelToggle side="right" expanded label="details and legend" onClick={() => togglePanel("properties")} />}
              />
              <LegendPanel />
            </aside>
          )}
          {!(sequenceTab && readOnly) && hidden.properties && !presenting && (
            <div className={`${RAIL} border-l border-zinc-200 dark:border-zinc-800`}>
              <PanelToggle side="right" expanded={false} label="details and legend" onClick={() => togglePanel("properties")} />
            </div>
          )}
        </main>
      </div>
      {helpOpen && <ShortcutsHelp onClose={() => setHelpOpen(false)} />}
      {paletteOpen && <CommandPalette readOnly={readOnly} onClose={() => setPaletteOpen(false)} />}
      {searchOpen && <SearchDialog replacing={searchOpen === "replace"} canReplace={!readOnly} onClose={() => setSearchOpen(false)} />}
      <DeleteContainerDialog />
      </ReadOnlyContext.Provider>
    </ReactFlowProvider>
  );
}
