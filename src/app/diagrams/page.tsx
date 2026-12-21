"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type DragEvent, type ReactNode } from "react";
import { LogoMark } from "@/components/app/Logo";
import Footer from "@/components/landing/Footer";
import { ThemeToggle, useMounted } from "@/components/app/theme-toggle";
import { createBlankDiagram } from "@/lib/diagram/factory";
import type { Diagram } from "@/lib/diagram/types";
import { useUnsavedGuard } from "@/components/editor/shared/useUnsavedGuard";
import {
  openDiagramFromDevice,
  openDroppedDiagram,
  openLaunchedDiagram,
  startDiagram,
  supportsFilePicker,
  takeDroppedFile,
} from "@/lib/diagram/persistence/file";
import { pruneRecentTemplates, recentFirst, useRecentTemplates } from "@/lib/editor/recentTemplates";
import {
  clearRecoveryCopy,
  setRecoveryEnabled,
  takeLostUnsaved,
  useRecoveryCopy,
  useRecoveryEnabled,
  type RecoveryCopy,
} from "@/lib/diagram/persistence/recovery";
import { downloadLegacyItem, readLegacyItems, removeLegacyItems, type LegacyItem } from "@/lib/diagram/legacy";
import { toast } from "@/lib/editor/toast";
import { TEMPLATE_CATEGORIES, describeTemplate, templates } from "@/templates";
import { startFromTemplate } from "@/lib/editor/startTemplate";
import ImportDialog, { describeImport } from "@/components/editor/dialogs/ImportDialog";
import TemplatePreview from "@/components/templates/TemplatePreview";
import { ImportError, diagramFromImport, importDiagramFile, isImportable, type ImportResult } from "@/lib/diagram/import/importFile";

const noopSubscribe = () => () => {};
const NO_ITEMS: LegacyItem[] = [];
let legacySnapshot: LegacyItem[] | null = null;

/** How many template cards the start page shows before sending people to the templates page. */
const START_PAGE_TEMPLATES = 6;

/** Read once per page load; a stable reference keeps useSyncExternalStore from looping. */
function getLegacySnapshot(): LegacyItem[] {
  legacySnapshot ??= readLegacyItems();
  return legacySnapshot;
}

const ICONS = {
  plus: "M12 5v14M5 12h14",
  folder: "M3 7h6l2 2h10v10H3zM3 7V5h6",
  template: "M4 4h16v5H4zM4 13h7v7H4zM15 13h5v7h-5z",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
  arrow: "M5 12h14M13 6l6 6-6 6",
  import: "M12 3v12M7 10l5 5 5-5M5 21h14",
};

function Icon({ path, className = "h-5 w-5" }: { path: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={path} />
    </svg>
  );
}

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer.types.includes("Files");
}

const CARD =
  "group flex flex-col gap-3 rounded-2xl border p-6 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-wait disabled:opacity-60 dark:focus-visible:outline-zinc-100";
const CARD_PLAIN = `${CARD} border-zinc-200 hover:border-zinc-400 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:border-zinc-600 dark:hover:bg-zinc-900`;
const ICON_BOX = "flex h-10 w-10 items-center justify-center rounded-xl";

function ActionCard({
  icon,
  title,
  body,
  primary = false,
  disabled,
  onClick,
  children,
  className = "",
}: {
  icon: string;
  title: string;
  body: string;
  className?: string;
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`${primary ? `${CARD} border-transparent bg-foreground text-background hover:bg-[#383838] dark:hover:bg-[#ccc]` : CARD_PLAIN} ${className}`}
    >
      <span className={`${ICON_BOX} ${primary ? "bg-background/15" : "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"}`}>
        <Icon path={icon} />
      </span>
      <span className="flex items-center gap-1.5 font-semibold">
        {title}
        <Icon path={ICONS.arrow} className="h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </span>
      <span className={`text-sm ${primary ? "opacity-75" : "text-zinc-600 dark:text-zinc-400"}`}>{body}</span>
      {children}
    </button>
  );
}

/** A template to start from, with a picture of what it actually holds (drawn from the template itself). */
function TemplateCard({
  name,
  body,
  meta,
  recent,
  build,
  onClick,
}: {
  name: string;
  body: string;
  meta: string;
  recent: boolean;
  build: () => Diagram;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className={CARD_PLAIN}>
      <span className="block w-full shrink-0 overflow-hidden rounded-xl">
        <TemplatePreview build={build} name={name} />
      </span>
      <span className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 font-semibold">
          {name}
          <Icon path={ICONS.arrow} className="h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
        </span>
        <span className="text-sm text-zinc-600 dark:text-zinc-400">{body}</span>
        {(meta || recent) && (
          <span className="text-xs font-medium text-zinc-500">{[recent ? "Recently used" : "", meta].filter(Boolean).join(" · ")}</span>
        )}
      </span>
    </button>
  );
}

export default function StartPage() {
  const router = useRouter();
  const found = useSyncExternalStore(noopSubscribe, getLegacySnapshot, () => NO_ITEMS);
  const [removed, setRemoved] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [opening, setOpening] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  // Which browser this is is only known on the client.
  const mounted = useMounted();
  const legacy = removed ? NO_ITEMS : found;
  const allStarterTemplates = templates.filter((template) => template.id !== "blank");
  const recentIds = useRecentTemplates();
  useEffect(() => pruneRecentTemplates(templates.map((template) => template.id)), []);
  const recentTemplates = recentIds.flatMap((id) => allStarterTemplates.filter((template) => template.id === id));
  // What was used lately comes first, then the usual order; the rest, with search and categories, are on the templates page.
  const starterTemplates = recentFirst(allStarterTemplates, recentIds).slice(0, START_PAGE_TEMPLATES);
  // A diagram can still be open in memory, e.g. after the browser's Back button from the editor.
  const { guard, dialog: unsavedDialog } = useUnsavedGuard();
  const recovered = useRecoveryCopy();
  const recoveryOn = useRecoveryEnabled();
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  // Came here after leaving a diagram with unsaved changes that nothing kept (read once, after mounting).
  const [lostUnsaved, setLostUnsaved] = useState(false);
  useEffect(() => {
    // sessionStorage is only on the client, so this is read after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (takeLostUnsaved()) setLostUnsaved(true);
  }, []);

  // Installed in Chrome or Edge, double-clicking a diagram file opens a window here with that file.
  useEffect(() => {
    window.launchQueue?.setConsumer((params) => {
      const [handle] = params.files;
      if (handle) void openDiagram(() => openLaunchedDiagram(handle));
    });
    // A launched window starts here once; the consumer only needs setting up then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function recover(copy: RecoveryCopy) {
    guard(() => {
      startDiagram(copy.diagram);
      router.push("/editor");
    });
  }

  function startBlank() {
    guard(() => {
      startDiagram(createBlankDiagram());
      router.push("/editor");
    });
  }

  function startTemplate(id: string) {
    const template = templates.find((candidate) => candidate.id === id);
    if (!template) return;
    guard(() => {
      startFromTemplate(template);
      router.push("/editor");
    });
  }

  async function openDiagram(open: () => Promise<unknown>) {
    setOpening(true);
    try {
      if (await open()) router.push("/editor");
    } finally {
      setOpening(false);
    }
  }

  function openFile() {
    guard(() => void openDiagram(openDiagramFromDevice), {
      picker: { continueLabel: "Open…", next: "Now choose the diagram to open." },
    });
  }

  function dropFile(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    // Starts reading synchronously, while the browser still allows access to the dropped file.
    const dropped = takeDroppedFile(event.dataTransfer);
    guard(() =>
      void openDiagram(async () => {
        const file = await dropped;
        // Visio, draw.io, Mermaid, Terraform and CSV files are imported into a new diagram; anything else is opened as a diagram file.
        if (file && isImportable(file.file.name)) {
          try {
            return startImported(await importDiagramFile(file.file));
          } catch (problem) {
            toast.error(`Couldn't import "${file.file.name}"`, {
              description: problem instanceof ImportError ? problem.message : "Check it's a Visio (.vsdx) or draw.io file, Mermaid, Terraform (.tf) or a CSV list.",
            });
            return null;
          }
        }
        return openDroppedDiagram(file);
      }),
    );
  }

  /** Opens an import as a new diagram and says what came in. */
  function startImported(result: ImportResult) {
    const diagram = diagramFromImport(result);
    startDiagram(diagram);
    const { title, details } = describeImport(result);
    toast.success(title, { description: "Save it to keep it as a Building Block diagram.", details });
    return diagram;
  }

  return (
    <div
      className="relative flex min-h-full w-full flex-1 flex-col overflow-x-clip"
      onDragEnter={(event) => {
        if (hasFiles(event)) setDragging(true);
      }}
    >
      {/* A faint dot grid, like the editor canvas, that fades out downward. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-96 bg-[radial-gradient(circle,rgb(113_113_122/0.28)_1px,transparent_1px)] bg-[length:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent)]"
      />
      <header className="border-b border-zinc-200/70 dark:border-zinc-800/70">
        <nav className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <LogoMark className="h-6 w-6" />
            Building Block
          </Link>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-12 px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
        <section className="flex flex-col gap-8">
          <div className="flex max-w-2xl flex-col gap-3">
            <span className="w-fit rounded-full border border-zinc-200 bg-white/70 px-3 py-1 text-xs font-medium text-zinc-600 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-400">
              Free, no account
            </span>
            <h1 className="text-4xl font-semibold tracking-tight text-balance text-zinc-950 sm:text-5xl dark:text-zinc-50">Start a diagram</h1>
            <p className="text-lg text-pretty text-zinc-600 dark:text-zinc-400">Begin with an empty canvas, or pick up where you left off.</p>
          </div>
          {lostUnsaved && !recovered && (
            <div
              role="alert"
              className="flex flex-col gap-4 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950 sm:flex-row sm:items-center dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
            >
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">Your last diagram wasn&apos;t saved, so it couldn&apos;t be brought back</h2>
                <p className="mt-1 text-amber-900/80 dark:text-amber-100/80">
                  Diagrams live only in this page until you save them to a file. {recoveryOn
                    ? "Recovery copies are on now: next time, unsaved changes are kept here after a reload."
                    : "Turn on recovery copies to keep unsaved changes in this browser across reloads and crashes, until you save them."}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {!recoveryOn && (
                  <button
                    type="button"
                    className="rounded-lg bg-amber-900 px-3 py-2 text-sm font-medium text-white hover:bg-amber-800 dark:bg-amber-200 dark:text-amber-950 dark:hover:bg-amber-100"
                    onClick={() => setRecoveryEnabled(true)}
                  >
                    Turn on recovery copies
                  </button>
                )}
                <button
                  type="button"
                  className="rounded-lg border border-amber-300 px-3 py-2 text-sm font-medium hover:bg-amber-100 dark:border-amber-800 dark:hover:bg-amber-900"
                  onClick={() => setLostUnsaved(false)}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          {recovered && (
            <div
              role="region"
              aria-label="Unsaved changes"
              className="flex flex-col gap-4 rounded-2xl border border-blue-200 bg-blue-50 p-5 text-sm text-blue-950 sm:flex-row sm:items-center dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-100"
            >
              <div className="min-w-0 flex-1">
                <h2 className="truncate font-semibold">Unsaved changes to &ldquo;{recovered.diagram.name}&rdquo;</h2>
                <p className="mt-1 text-blue-900/80 dark:text-blue-100/80">
                  Kept in this browser {mounted && new Date(recovered.keptAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.
                  Recover them, then save to a file.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {confirmingDiscard ? (
                  <button
                    type="button"
                    autoFocus
                    className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white"
                    onClick={() => {
                      clearRecoveryCopy();
                      setConfirmingDiscard(false);
                    }}
                    onBlur={() => setConfirmingDiscard(false)}
                  >
                    Delete the changes?
                  </button>
                ) : (
                  <button
                    type="button"
                    className="rounded-lg border border-blue-300 px-3 py-2 text-sm font-medium hover:bg-blue-100 dark:border-blue-800 dark:hover:bg-blue-900"
                    onClick={() => setConfirmingDiscard(true)}
                  >
                    Discard
                  </button>
                )}
                <button
                  type="button"
                  className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700"
                  onClick={() => recover(recovered)}
                >
                  Recover
                </button>
              </div>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <ActionCard primary icon={ICONS.plus} title="New blank diagram" body="An empty canvas with the default colour legend." onClick={startBlank} />
            <ActionCard
              icon={ICONS.folder}
              title={opening ? "Opening…" : "Open a diagram file"}
              body="Carry on with a .json file you saved from Building Block."
              disabled={opening}
              onClick={openFile}
            >
              <span className="mt-auto text-xs text-zinc-500">Or drop the file anywhere on this page</span>
            </ActionCard>
            <ActionCard
              icon={ICONS.import}
              title="Import from Visio, draw.io or Mermaid"
              body="Bring in a .drawio file as architecture tabs, or a Mermaid sequence diagram as a sequence tab. You can drop those here too."
              className="sm:col-span-2 lg:col-span-1"
              onClick={() => guard(() => setImporting(true))}
            />
          </div>
        </section>

        {starterTemplates.length > 0 && (
          <section className="flex flex-col gap-4">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Start from a template</h2>
              <Link href="/templates" className="text-sm font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
                All {allStarterTemplates.length} templates →
              </Link>
            </div>
            {recentTemplates.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-zinc-500">Recently used:</span>
                {recentTemplates.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => startTemplate(template.id)}
                    className="rounded-full border border-zinc-300 px-3 py-1.5 font-medium text-zinc-700 transition-colors hover:border-zinc-500 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-zinc-500 dark:hover:bg-zinc-800 dark:focus-visible:outline-zinc-100"
                  >
                    {template.name}
                  </button>
                ))}
              </div>
            )}
            <nav aria-label="Browse templates by category" className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-zinc-500">Browse by category:</span>
              {TEMPLATE_CATEGORIES.filter((name) => allStarterTemplates.some((template) => template.category === name)).map((name) => (
                <Link
                  key={name}
                  href={`/templates?category=${encodeURIComponent(name)}`}
                  className="rounded-full border border-zinc-300 px-3 py-1.5 font-medium text-zinc-700 transition-colors hover:border-zinc-500 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-zinc-500 dark:hover:bg-zinc-800 dark:focus-visible:outline-zinc-100"
                >
                  {name} ({allStarterTemplates.filter((template) => template.category === name).length})
                </Link>
              ))}
            </nav>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {starterTemplates.map((template) => (
                <TemplateCard
                  key={template.id}
                  name={template.name}
                  body={template.description}
                  meta={describeTemplate(template)}
                  recent={recentTemplates.includes(template)}
                  build={template.build}
                  onClick={() => startTemplate(template.id)}
                />
              ))}
            </div>
          </section>
        )}

        <section className="flex gap-4 rounded-2xl border border-zinc-200 bg-zinc-50 p-5 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
          <span className={`${ICON_BOX} shrink-0 border border-zinc-200 bg-white text-emerald-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-emerald-400`}>
            <Icon path={ICONS.lock} />
          </span>
          <div>
            <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">Your diagrams are your files</h2>
            <p className="mt-1">
              No account and no server. Use <span className="font-medium">Save</span> in the editor to keep your work as a{" "}
              <code className="font-mono text-xs">.json</code> file, and open it here next time.{" "}
              {mounted &&
                (supportsFilePicker()
                  ? "This browser saves straight back to the file you opened."
                  : "This browser can't save over a file, so each Save downloads a new copy. Chrome or Edge can save in place.")}
            </p>
            {mounted && (
              <label className="mt-3 flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={recoveryOn}
                  onChange={(event) => setRecoveryEnabled(event.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-zinc-900 dark:accent-zinc-100"
                />
                <span>
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">Keep a recovery copy in this browser</span>{" "}
                  (off unless you turn it on). Unsaved changes stay here until you save them, so a reload or crash doesn&apos;t lose
                  them. Turning it off deletes the copy.
                </span>
              </label>
            )}
          </div>
        </section>

        {legacy.length > 0 && (
          <div role="region" aria-label="Diagrams from an earlier version" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
            <h2 className="font-semibold">Diagrams from an earlier version are still in this browser</h2>
            <p className="mt-1">
              Earlier versions stored diagrams here. They can no longer be opened from the app, so download each one as a file. Then remove
              the browser copies, or leave them alone.
            </p>
            <ul className="mt-3 flex flex-col divide-y divide-amber-200 dark:divide-amber-900">
              {legacy.map((item) => (
                <li key={item.key} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="min-w-0 truncate">
                    {item.name} <span className="text-xs opacity-70">({item.kind})</span>
                  </span>
                  <button type="button" className="shrink-0 rounded border border-amber-400 px-2.5 py-1 text-xs font-medium hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900" onClick={() => downloadLegacyItem(item)}>
                    Download
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded border border-amber-400 px-3 py-1.5 text-xs font-medium hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900"
                onClick={async () => {
                  for (const item of legacy) {
                    downloadLegacyItem(item);
                    // Browsers drop downloads fired back to back.
                    await new Promise((resolve) => setTimeout(resolve, 300));
                  }
                }}
              >
                Download all
              </button>
              {confirmingRemove ? (
                <button
                  type="button"
                  autoFocus
                  className="rounded bg-red-600 px-3 py-1.5 text-xs font-medium text-white"
                  onClick={() => {
                    removeLegacyItems();
                    setRemoved(true);
                    toast.success("Removed the old copies", { description: "Nothing from earlier versions is left in this browser." });
                  }}
                  onBlur={() => setConfirmingRemove(false)}
                >
                  Permanently remove them?
                </button>
              ) : (
                <button
                  type="button"
                  className="rounded border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                  onClick={() => setConfirmingRemove(true)}
                >
                  Remove from this browser
                </button>
              )}
            </div>
          </div>
        )}
      </main>

      <Footer />

      {unsavedDialog}
      {importing && (
        <ImportDialog
          action="Open"
          onClose={() => setImporting(false)}
          onImport={(result) => {
            setImporting(false);
            startImported(result);
            router.push("/editor");
          }}
        />
      )}

      {dragging && (
        // Covers the page while a file is dragged over it, so leaving it means the drag left the window.
        <div
          className="fixed inset-0 z-20 flex items-center justify-center bg-background/80 p-6 backdrop-blur-sm"
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={dropFile}
        >
          <div className="pointer-events-none flex w-full max-w-md flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-zinc-400 p-10 text-center dark:border-zinc-600">
            <Icon path={ICONS.folder} className="h-8 w-8 text-zinc-500" />
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">Drop to open your diagram</p>
            <p className="text-sm text-zinc-500">A .json file saved from Building Block, or a Visio, draw.io, Mermaid, Terraform or CSV file to import</p>
          </div>
        </div>
      )}
    </div>
  );
}
