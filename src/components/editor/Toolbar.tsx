"use client";

import { hiddenIds } from "@/lib/diagram/features/layers";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useRegisterCommands } from "./shared/commands";
import { reportIfStaleApp } from "@/lib/editor/staleApp";
import { addImportAsTabs } from "./shared/importAsTabs";
import { useReactFlow } from "@xyflow/react";
import { useTheme } from "next-themes";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import {
  downloadBlob,
  mergeCommentsFromDevice,
  openDiagramFromDevice,
  saveDiagramToFile,
  startDiagram,
  supportsFilePicker,
  useFileStore,
  useIsDirty,
  useUntouchedNewDiagram,
} from "@/lib/diagram/persistence/file";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { setRecoveryEnabled, useRecoveryEnabled } from "@/lib/diagram/persistence/recovery";
import {
  boundsWithLabels,
  canvasToPng,
  componentsCsv,
  connectionsCsv,
  exportTitle,
  legendUsedIn,
  pdfFromPages,
  renderComposite,
  renderSvg,
  type RenderedComposite,
} from "@/lib/diagram/export/export";
import { CODE_FORMATS, DATA_FORMATS, IMAGE_FORMATS, describeFiles, planExport, type ExportFormat, type ExportView } from "@/lib/diagram/export/exportPlan";
import HistoryDialog from "./dialogs/HistoryDialog";
import { buildViewerHtml } from "@/lib/diagram/export/exportViewer";
import { solutionDocument } from "@/lib/diagram/export/exportDocument";
import { codeForView } from "@/lib/diagram/export/exportCode";
import { createZip } from "@/lib/editor/zip";
import ExportDialog, { type ExportChoice, type ExportPrefs } from "./dialogs/ExportDialog";
import ImportDialog from "./dialogs/ImportDialog";
import { toast } from "@/lib/editor/toast";
import { useUnsavedGuard } from "./shared/useUnsavedGuard";
import { Icon } from "./shared/Icon";
import { useReadOnly } from "./shared/viewMode";
import { useCompareView } from "./shared/compareView";
import { useRenderEverything } from "./shared/exportRendering";
import { changeMarksForView } from "@/lib/diagram/features/compare";
import { LogoMark } from "@/components/app/Logo";
import { ThemeToggle } from "@/components/app/theme-toggle";

const SECONDARY_BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-300 px-2.5 text-sm font-medium transition-colors hover:bg-zinc-50 disabled:opacity-60 sm:px-3 dark:border-zinc-700 dark:hover:bg-zinc-900";
const GHOST_BUTTON =
  "inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 aria-expanded:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:aria-expanded:bg-zinc-800";
const ICON_BUTTON =
  "inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100";
const MENU =
  "absolute z-50 mt-1.5 w-60 max-w-[calc(100vw-1rem)] rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900";
/** w-60 above. */
const MENU_WIDTH = 240;
const DIVIDER ="mx-1 hidden h-5 w-px bg-zinc-200 sm:block dark:bg-zinc-800";

const EXPORT_PREFS_KEY = "bb:export";
/** Earlier versions remembered only the picture style, under this key. */
const OLD_EXPORT_THEME_KEY = "bb:exportTheme";
const ALL_FORMATS = [...IMAGE_FORMATS, ...CODE_FORMATS, ...DATA_FORMATS];

/** The last export's choices, so the dialog opens the way it was left. */
function readExportPrefs(): ExportPrefs {
  const fallback: ExportPrefs = { formats: ["png"], bundle: "one", theme: "light", legend: true };
  try {
    const saved = JSON.parse(window.localStorage.getItem(EXPORT_PREFS_KEY) ?? "{}");
    const formats = Array.isArray(saved.formats) ? saved.formats.filter((f: ExportFormat) => ALL_FORMATS.includes(f)) : [];
    const oldTheme = window.localStorage.getItem(OLD_EXPORT_THEME_KEY);
    return {
      formats: formats.length ? formats : fallback.formats,
      bundle: saved.bundle === "separate" ? "separate" : "one",
      theme: (saved.theme ?? oldTheme) === "dark" ? "dark" : "light",
      legend: saved.legend !== false,
      pdfPage: {
        paper: ["a4", "a3", "letter", "legal"].includes(saved.pdfPage?.paper) ? saved.pdfPage.paper : "fit",
        orientation: ["landscape", "portrait"].includes(saved.pdfPage?.orientation) ? saved.pdfPage.orientation : "auto",
      },
    };
  } catch {
    return fallback;
  }
}

function saveExportPrefs(prefs: ExportPrefs) {
  try {
    window.localStorage.setItem(EXPORT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // The choices just aren't remembered.
  }
}

/** Browsers drop downloads fired back to back. */
const BETWEEN_DOWNLOADS_MS = 400;

const MENU_ITEM =
  "flex w-full items-center justify-between gap-4 rounded-md px-2 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800";

function FileMenu({
  onNew,
  onOpen,
  onImport,
  onSave,
  onSaveAs,
  onMergeComments,
  onHistory,
}: {
  onNew: () => void;
  onOpen: () => void;
  /** Absent in view mode. */
  onImport?: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  /** Absent in view mode. */
  onMergeComments?: () => void;
  /** Absent in view mode. */
  onHistory?: () => void;
}) {
  const [open, setOpen] = useState(false);
  // On phones the toolbar wraps and File can land near the right edge: open leftwards then.
  const [alignRight, setAlignRight] = useState(false);
  const recoveryOn = useRecoveryEnabled();
  const mod = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
  const items = [
    { label: "New diagram", run: onNew, keys: "" },
    { label: "Open…", run: onOpen, keys: "" },
    ...(onImport ? [{ label: "Import Visio, draw.io or Mermaid…", run: onImport, keys: "" }] : []),
    { label: "Save", run: onSave, keys: `${mod}S` },
    ...(onHistory ? [{ label: "Version history…", run: onHistory, keys: "" }] : []),
    ...(onMergeComments ? [{ label: "Merge comments from a file…", run: onMergeComments, keys: "" }] : []),
    { label: supportsFilePicker() ? "Save as…" : "Download a copy", run: onSaveAs, keys: supportsFilePicker() ? `${mod}⇧S` : "" },
  ];
  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        className={GHOST_BUTTON}
        onClick={(event) => {
          setAlignRight(event.currentTarget.getBoundingClientRect().left + MENU_WIDTH > window.innerWidth - 8);
          setOpen((value) => !value);
        }}
      >
        File
        <Icon name="chevronDown" className="h-3.5 w-3.5 opacity-60" />
      </button>
      {open && (
        <div role="menu" className={`${MENU} ${alignRight ? "right-0" : "left-0"}`}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={() => {
                setOpen(false);
                item.run();
              }}
            >
              <span className="font-medium">{item.label}</span>
              <span className="text-[11px] text-zinc-500">{item.keys}</span>
            </button>
          ))}
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={recoveryOn}
            className={`${MENU_ITEM} mt-1 border-t border-zinc-200 pt-2 dark:border-zinc-700`}
            title="Keeps unsaved changes in this browser until you save, so a reload or crash doesn't lose them"
            onClick={() => setRecoveryEnabled(!recoveryOn)}
          >
            <span className="flex flex-col">
              <span className="font-medium">Keep a recovery copy</span>
              <span className="text-[11px] text-zinc-500">Unsaved changes stay in this browser until saved</span>
            </span>
            <span
              aria-hidden
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${recoveryOn ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900" : "border-zinc-400"}`}
            >
              {recoveryOn && <Icon name="check" className="h-3 w-3" />}
            </span>
          </button>
          {!supportsFilePicker() && (
            <p className="mt-1 border-t border-zinc-200 px-2 pb-1 pt-2 text-[11px] leading-snug text-zinc-500 dark:border-zinc-700">
              This browser can&apos;t save over a file, so Save downloads a new copy each time. Chrome or Edge can save in place.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** What has happened to the diagram since it was last written to a file. */
function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function SaveStatus() {
  const dirty = useIsDirty();
  const untouched = useUntouchedNewDiagram();
  const { fileName, handle, saving, error, savedAt } = useFileStore();
  const pill = "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium";
  const dot = (color: string) => <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${color}`} />;
  if (error) {
    return (
      <span role="alert" className={`${pill} bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300`}>
        {dot("bg-red-500")}Not saved
      </span>
    );
  }
  if (saving) return <span className={`${pill} text-zinc-500`}>{dot("animate-pulse bg-zinc-400")}Saving…</span>;
  if (dirty && untouched) {
    return (
      <span className={`${pill} text-zinc-500`} title="Not in a file yet. Save to keep it: Building Block doesn't store diagrams.">
        {dot("bg-zinc-400")}
        <span className="hidden sm:inline">Not saved yet</span>
        <span className="sm:hidden">New</span>
      </span>
    );
  }
  if (dirty) {
    return (
      <span
        className={`${pill} bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300`}
        title={
          handle
            ? "Saving to the file in a moment."
            : savedAt
              ? `Changed since you last downloaded it at ${formatTime(savedAt)}. Save to download the latest.`
              : "Not in a file yet. Save to keep it: Building Block doesn't store diagrams."
        }
      >
        {dot("bg-amber-500")}
        <span className="hidden sm:inline">{handle ? "Unsaved changes" : savedAt ? "Changed since download" : "Not saved to a file"}</span>
        <span className="sm:hidden">Unsaved</span>
      </span>
    );
  }
  if (fileName) {
    return (
      <span className={`${pill} min-w-0 text-zinc-500`} title={savedAt ? `Saved to ${fileName} at ${formatTime(savedAt)}` : `Saved to ${fileName}`}>
        {dot("bg-emerald-500")}
        <span className="hidden max-w-48 truncate md:inline">{fileName}</span>
        <span className="md:hidden">Saved</span>
      </span>
    );
  }
  return null;
}

export default function Toolbar({
  onShowShortcuts,
  onSearch,
  onPresent,
}: {
  onShowShortcuts: () => void;
  onSearch: () => void;
  /** Starts presentation mode (F5). */
  onPresent: () => void;
}) {
  const router = useRouter();
  const { getNodes, getNodesBounds } = useReactFlow();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const diagram = useDiagramStore((state) => state.diagram);
  const renameDiagram = useDiagramStore((state) => state.renameDiagram);
  const setSelection = useDiagramStore((state) => state.setSelection);
  const undo = useDiagramStore((state) => state.undo);
  const redo = useDiagramStore((state) => state.redo);
  const canUndo = useDiagramStore((state) => state.past.length > 0);
  const canRedo = useDiagramStore((state) => state.future.length > 0);
  const [exporting, setExporting] = useState(false);
  const { guard: guardUnsaved, dialog: unsavedDialog } = useUnsavedGuard();
  const hasFile = useFileStore((state) => state.handle !== null);
  const saving = useFileStore((state) => state.saving);
  const dirty = useIsDirty();
  const untouched = useUntouchedNewDiagram();
  const readOnly = useReadOnly();

  const section = getActiveSection(diagram);
  const mod = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
  useRegisterCommands("toolbar", [
    { id: "new", label: "New diagram", group: "File", words: "blank", run: () => handleNew() },
    { id: "open", label: "Open a diagram…", group: "File", words: "file", run: () => handleOpen() },
    { id: "save", label: "Save", group: "File", keys: `${mod}S`, run: () => void saveDiagramToFile() },
    { id: "save-as", label: supportsFilePicker() ? "Save as…" : "Download a copy", group: "File", run: () => void saveDiagramToFile({ saveAs: true }) },
    { id: "export", label: "Export…", group: "File", words: "download png svg pdf csv picture", run: () => setExportOpen(true) },
    { id: "import", label: "Import Visio, draw.io or Mermaid…", group: "File", words: "vsdx terraform csv", edits: true, run: () => setImportOpen(true) },
    { id: "history", label: "Version history…", group: "File", words: "checkpoint restore", edits: true, run: () => setHistoryOpen(true) },
    { id: "theme", label: resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode", group: "View", words: "theme colour", run: () => setTheme(resolvedTheme === "dark" ? "light" : "dark") },
    { id: "start-page", label: "Back to the start page", group: "File", words: "home close", run: () => handleLeave() },
  ]);

  function handleNew() {
    guardUnsaved(() => startDiagram(createBlankDiagram()));
  }

  function handleOpen() {
    // The file picker has to start from the click, so ask about unsaved changes only if there are any.
    guardUnsaved(() => void openDiagramFromDevice(), {
      picker: { continueLabel: "Open…", next: "Now choose the diagram to open." },
    });
  }

  function handleLeave() {
    guardUnsaved(() => {
      // Leaving closes the diagram: it's in its file (or was deliberately discarded), not kept here.
      useFileStore.setState({ opened: false });
      router.push("/diagrams");
    });
  }

  const nextFrames = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

  /**
   * Waits until the canvas has drawn the section: all its nodes and connections in the DOM. Node sizes are known
   * before anything is drawn, and a connection is only drawn once its ends have been measured, so this counts
   * what's on the page rather than asking React Flow.
   */
  /** Waits for the canvas to draw a view: `nodeCount` in all, of which `shownCount` aren't on a hidden layer. */
  async function waitForSection(nodeCount: number, edgeCount: number, shownCount = nodeCount) {
    for (let attempt = 0; attempt < 40; attempt++) {
      await nextFrames();
      const canvas = document.querySelector(".react-flow__viewport");
      if (
        getNodes().length === nodeCount &&
        canvas?.querySelectorAll(".react-flow__node").length === shownCount &&
        canvas.querySelectorAll(".react-flow__edge").length === edgeCount
      ) {
        return;
      }
    }
  }

  /** Waits for a sequence tab's sheet to be on screen. */
  async function waitForSequenceSheet(): Promise<HTMLElement | null> {
    for (let attempt = 0; attempt < 40; attempt++) {
      await nextFrames();
      const sheet = document.querySelector<HTMLElement>(".bb-sequence-sheet");
      if (sheet) return sheet;
    }
    return null;
  }

  /** Puts the app in the picture style while images render (they're drawn from the live page). */
  async function inTheme<T>(style: "light" | "dark", run: () => Promise<T>): Promise<T> {
    if (resolvedTheme === style) return run();
    const previous = theme;
    setTheme(style);
    for (let attempt = 0; attempt < 40; attempt++) {
      await nextFrames();
      if (document.documentElement.classList.contains("dark") === (style === "dark")) break;
    }
    await nextFrames();
    try {
      return await run();
    } finally {
      if (previous) setTheme(previous);
    }
  }

  /**
   * Makes the chosen files and downloads them, as one .zip or one by one. The canvas only renders one view,
   * so it steps through the views being pictured, then puts back what was open.
   */
  async function runExport(choice: ExportChoice) {
    setExportOpen(false);
    saveExportPrefs({ formats: choice.formats, bundle: choice.bundle, theme: choice.theme, legend: choice.legend, pdfPage: choice.pdfPage });
    const plan = planExport(diagram, choice);
    if (!plan.files.length) return;

    const originalId = diagram.activeSectionId;
    const originalDetailId = diagram.activeDetailId;
    const { setActiveSection, openDetail } = useDiagramStore.getState();
    // Only pictures need the canvas; code is written from the diagram itself.
    const pictured = [
      ...new Map(
        plan.files
          .filter((file) => IMAGE_FORMATS.includes(file.format))
          .flatMap((file) => file.views)
          .map((view) => [view.id, view]),
      ).values(),
    ];
    const needs = (format: ExportFormat) => plan.files.some((file) => file.format === format);
    setExporting(true);
    // The picture is taken from the canvas's DOM, so mount the parts that are off screen too.
    useRenderEverything.getState().set(true);
    setSelection([]);
    useDiagramStore.getState().setSelectedEdge(null);
    try {
      // Render each pictured view once, in whichever forms the chosen formats need.
      const pages = new Map<string, RenderedComposite>();
      const svgs = new Map<string, Blob>();
      const alts = new Map<string, string>();
      if (pictured.length) {
        await inTheme(choice.theme, async () => {
          for (const target of pictured) {
            setActiveSection(target.sectionId);
            if (target.componentId) openDetail(target.componentId);
            const view = getActiveSection(useDiagramStore.getState().diagram);
            // A sequence tab is one sheet drawn at its full size; a canvas is the area its nodes cover.
            const sheet = view.sequence ? await waitForSequenceSheet() : null;
            if (!view.sequence) {
              // What a hidden layer hides isn't drawn, nor are the connections to it.
              const hidden = hiddenIds(view.nodes, diagram.layers);
              const edges = (view.edges ?? []).filter((edge) => !hidden.has(edge.source) && !hidden.has(edge.target)).length;
              await waitForSection(view.nodes.length, edges, view.nodes.length - hidden.size);
            }
            const viewport = sheet ?? document.querySelector<HTMLElement>(".react-flow__viewport");
            if (!viewport) throw new Error("The canvas isn't showing");
            const options = {
              viewport,
              bounds: sheet ? { x: 0, y: 0, width: sheet.offsetWidth, height: sheet.offsetHeight } : boundsWithLabels(getNodesBounds(getNodes().filter((node) => !node.hidden)), viewport),
              title: exportTitle(diagram, view),
              // While a comparison is shown, the picture's legend says what the change colours mean.
              // Left out entirely when the person chose a picture without a legend.
              legend: choice.legend
                ? [
                    ...legendUsedIn(diagram, view),
                    ...(changeMarksForView(diagram, useCompareView.getState().pair, view)?.legend ?? []),
                  ]
                : [],
              dark: choice.theme === "dark",
              branding: diagram.branding,
              alt: view.parent ? undefined : view.alt,
            };
            if (options.alt) alts.set(target.id, options.alt);
            if (needs("png") || needs("pdf")) pages.set(target.id, await renderComposite(options));
            if (needs("svg") || needs("html")) svgs.set(target.id, await renderSvg(options));
          }
        });
      }

      /** The viewer page for some views: their SVG pictures, one tab each. */
      const viewerFile = async (views: ExportView[]) => {
        const pagesForViewer = await Promise.all(
          views.map(async (view) => ({
            label: view.tabLabel ? `${view.tabLabel} › ${view.label}` : view.label,
            svg: await svgs.get(view.id)!.text(),
            alt: alts.get(view.id),
          })),
        );
        return new Blob([buildViewerHtml(diagram.name || "Diagram", pagesForViewer, choice.theme === "dark", diagram.branding)], { type: "text/html" });
      };

      // The document links the PNGs exported with it by file name.
      const pictureNames = new Map(plan.files.filter((file) => file.format === "png").map((file) => [file.views[0].id, file.name]));

      /** The contents of one planned file. */
      const fileBlob = async (file: (typeof plan.files)[number]): Promise<Blob> => {
        switch (file.format) {
          case "png":
            return canvasToPng(pages.get(file.views[0].id)!.canvas);
          case "pdf":
            return pdfFromPages(file.views.map((view) => pages.get(view.id)!), choice.pdfPage, {
              title: diagram.name,
              subject: file.views.flatMap((view) => (alts.get(view.id) ? [alts.get(view.id)!] : [])).join(" "),
            });
          case "svg":
            return svgs.get(file.views[0].id)!;
          case "html":
            return viewerFile(file.views);
          case "mermaid":
          case "plantuml":
            return new Blob([codeForView(diagram, file.views[0], file.format) ?? ""], { type: "text/plain;charset=utf-8" });
          case "document":
            return new Blob([solutionDocument(diagram, { images: pictureNames, date: new Date().toISOString().slice(0, 10) })], {
              type: "text/markdown;charset=utf-8",
            });
          case "components-csv":
            return componentsCsv(diagram);
          case "connections-csv":
            return connectionsCsv(diagram);
          case "json":
            return new Blob([JSON.stringify(diagram, null, 2)], { type: "application/json" });
          case "vsdx": {
            const { buildVsdx } = await import("@/lib/diagram/export/exportVisio");
            const { bytes, skipped } = buildVsdx(diagram);
            if (skipped.length) {
              toast.warning(`Left ${skipped.length === 1 ? "a sequence tab" : `${skipped.length} sequence tabs`} out of the Visio drawing`, {
                description: "Visio has no sequence diagrams without its UML stencils. Export them as Mermaid or PNG instead.",
                details: skipped,
              });
            }
            return new Blob([bytes as BlobPart], { type: "application/vnd.ms-visio.drawing" });
          }
        }
      };

      const blobs: { name: string; blob: Blob }[] = [];
      for (const file of plan.files) {
        const blob = await fileBlob(file);
        blobs.push({ name: file.name, blob });
      }

      if (plan.zipName) {
        const entries = await Promise.all(
          blobs.map(async ({ name, blob }) => ({ name, data: new Uint8Array(await blob.arrayBuffer()) })),
        );
        downloadBlob(new Blob([createZip(entries) as BlobPart], { type: "application/zip" }), plan.zipName);
        toast.success(`Downloaded ${plan.zipName}`, { description: `A zip with ${describeFiles(plan.files)}.` });
      } else {
        for (const [index, { name, blob }] of blobs.entries()) {
          if (index) await new Promise((resolve) => setTimeout(resolve, BETWEEN_DOWNLOADS_MS));
          downloadBlob(blob, name);
        }
        if (blobs.length === 1) {
          toast.success(`Downloaded ${blobs[0].name}`, {
            description: plan.files[0].format === "json" ? "Open it again any time with File → Open." : undefined,
          });
        } else {
          toast.success(`Downloaded ${blobs.length} files`, {
            description: "If some are missing, allow this site to download several files, then try again.",
            details: blobs.map((entry) => entry.name),
          });
        }
      }
    } catch (error) {
      console.error(error);
      if (!reportIfStaleApp(error)) toast.error("Couldn't export", {
        description: "Please try again. If it keeps failing, save the diagram with File → Save so your work is safe.",
      });
    } finally {
      if (pictured.length) {
        setActiveSection(originalId);
        if (originalDetailId) openDetail(originalDetailId);
      }
      setExporting(false);
      useRenderEverything.getState().set(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-2 border-b border-zinc-200 bg-white px-2 py-1.5 sm:gap-x-1.5 sm:px-3 dark:border-zinc-800 dark:bg-zinc-950">
      <button
        type="button"
        title="Back to the start page"
        aria-label="Back to the start page"
        className="group inline-flex h-8 shrink-0 items-center gap-1 rounded-md pl-1 pr-1.5 text-zinc-800 transition-colors hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
        onClick={handleLeave}
      >
        <Icon name="arrowLeft" className="h-5 w-5 transition-transform group-hover:-translate-x-0.5" />
        <LogoMark className="h-6 w-6" />
      </button>
      <div className={DIVIDER} />
      <div className="flex min-w-0 items-center gap-1.5">
        <input
          aria-label="Diagram name"
          title="Click to rename this diagram"
          placeholder="Name this diagram"
          maxLength={80}
          size={Math.min(Math.max(diagram.name.length, 8), 32)}
          className="h-8 min-w-0 max-w-[45vw] rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold outline-none transition-colors placeholder:font-normal placeholder:text-zinc-400 hover:border-zinc-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 sm:max-w-none dark:hover:border-zinc-700"
          value={diagram.name}
          readOnly={readOnly}
          onChange={(event) => renameDiagram(event.target.value)}
          onFocus={(event) => event.target.select()}
          // An empty name would leave blank file names.
          onBlur={(event) => {
            if (!event.target.value.trim()) renameDiagram("Untitled Diagram");
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        <SaveStatus />
      </div>
      <FileMenu
        onNew={handleNew}
        onOpen={handleOpen}
        onImport={readOnly ? undefined : () => setImportOpen(true)}
        onSave={() => void saveDiagramToFile()}
        onSaveAs={() => void saveDiagramToFile({ saveAs: true })}
        onMergeComments={readOnly ? undefined : () => void mergeCommentsFromDevice()}
        onHistory={readOnly ? undefined : () => setHistoryOpen(true)}
      />

      <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
        {!readOnly && (
          <>
            <button type="button" title="Undo (Ctrl/⌘+Z)" aria-label="Undo" disabled={!canUndo} onClick={undo} className={ICON_BUTTON}>
              <Icon name="undo" />
            </button>
            <button type="button" title="Redo (Ctrl/⌘+Shift+Z)" aria-label="Redo" disabled={!canRedo} onClick={redo} className={ICON_BUTTON}>
              <Icon name="redo" />
            </button>
          </>
        )}
        <button type="button" title="Find in diagram (Ctrl/⌘+F)" aria-label="Find in diagram" onClick={onSearch} className={ICON_BUTTON}>
          <Icon name="search" />
        </button>
        <button type="button" title="Present: full screen, a tab at a time (F5)" aria-label="Present" onClick={onPresent} className={ICON_BUTTON}>
          <Icon name="play" />
        </button>
        <span className="hidden pointer-fine:contents">
          <button type="button" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" onClick={onShowShortcuts} className={ICON_BUTTON}>
            <Icon name="keyboard" />
          </button>
        </span>
        <div className={DIVIDER} />
        <div className="hidden sm:block">
          <ThemeToggle />
        </div>
        <div className={DIVIDER} />
        <button
          type="button"
          className={`${SECONDARY_BUTTON} ${dirty && !hasFile && !untouched ? "border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200 dark:hover:bg-amber-900" : ""}`}
          disabled={saving}
          title={hasFile ? "Saves to the open file (Ctrl/⌘+S)" : "Choose where to save the file (Ctrl/⌘+S)"}
          onClick={() => void saveDiagramToFile()}
        >
          <Icon name="save" />
          <span className="hidden sm:inline">Save</span>
        </button>
        <button
          type="button"
          disabled={exporting}
          aria-haspopup="dialog"
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-zinc-900 px-3 text-sm font-medium text-white transition-colors hover:bg-zinc-700 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          onClick={() => setExportOpen(true)}
        >
          <Icon name="download" />
          {exporting ? "Exporting…" : "Export"}
        </button>
      </div>
      {unsavedDialog}
      {historyOpen && <HistoryDialog onClose={() => setHistoryOpen(false)} />}
      {importOpen && (
        <ImportDialog
          legend={diagram.legend}
          action="Add as new tabs"
          onClose={() => setImportOpen(false)}
          onImport={(result) => {
            setImportOpen(false);
            addImportAsTabs(result);
          }}
        />
      )}
      {exportOpen && (
        <ExportDialog
          diagram={diagram}
          currentViewId={section.id}
          prefs={readExportPrefs()}
          markedViewIds={diagram.sections
            .filter((tab) => changeMarksForView(diagram, useCompareView.getState().pair, tab)?.legend.length)
            .map((tab) => tab.id)}
          onCancel={() => setExportOpen(false)}
          onExport={(choice) => void runExport(choice)}
        />
      )}
    </div>
  );
}
