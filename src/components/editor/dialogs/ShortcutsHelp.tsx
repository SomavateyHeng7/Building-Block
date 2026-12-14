"use client";

import { useRef } from "react";
import { useDialogFocus } from "../shared/useDialogFocus";

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: "Ctrl/⌘ + S", action: "Save to the open file (asks where the first time)" },
  { keys: "Ctrl/⌘ + Shift + S", action: "Save as a new file" },
  { keys: "Ctrl/⌘ + F", action: "Find a component, container, connection or sequence step on any tab" },
  { keys: "B", action: "Add a component (inside the selected container)" },
  { keys: "C", action: "Add a container" },
  { keys: "T", action: "Add a text box; double-click it (or press Enter) to write, Ctrl/⌘ + Enter or Esc to finish" },
  { keys: "Drag from a dot", action: "Connect a component to another (dots appear on hover, selection or touch)" },
  { keys: "Click / drag a blue arrow", action: "Add a connected component that way, or drag it onto another component to connect them" },
  { keys: "Double-click a line", action: "Type what flows and the protocol on the line (or select it and press Enter)" },
  { keys: "Arrow keys", action: "Nudge the selection by 1 px (hold Shift for 10 px)" },
  { keys: "Drag a box", action: "Snaps to other boxes' edges and middles, showing guides and gaps in px (hold Alt to move freely)" },
  { keys: "Drag a line", action: "Moves the part of the line under the pointer, snapping into line with its ends and nearby boxes (hold Alt to move freely)" },
  { keys: "Arrow keys on a line's handle", action: "Moves that part of the line 1 px (Shift: 10)" },
  { keys: "Double-click a line's handle", action: "Puts the line back as it was drawn" },
  { keys: "Drag a line's end dot", action: "Moves that end onto another component or one of its dots (mouse or touch)" },
  { keys: "Arrow keys on a line's end dot", action: "Moves that end to that side of its component" },
  { keys: "Drag a line's caption", action: "Moves the caption off the middle of the line (hold Alt to move freely)" },
  { keys: "Right-click a line", action: "Caption, route, reverse, reset or delete (or Shift+F10 with the line focused)" },
  { keys: "Alt + hover", action: "With one box selected, point at another to measure the distance between them in px" },
  { keys: "Delete / Backspace", action: "Delete the selection, including a selected connection (asks before deleting a container's components)" },
  { keys: "Ctrl/⌘ + G", action: "Group the selected components in a new container" },
  { keys: "Ctrl/⌘ + Shift + G", action: "Ungroup: remove the container, keeping its components" },
  { keys: "Ctrl/⌘ + Enter", action: "Open the selected component's internal design (L2)" },
  { keys: "Esc", action: "Clear the selection; with nothing selected, leave an internal design" },
  { keys: "Ctrl/⌘ + A", action: "Select everything on this tab" },
  { keys: "Ctrl/⌘ + C / X / V", action: "Copy, cut, paste" },
  { keys: "Ctrl/⌘ + D", action: "Duplicate the selection" },
  { keys: "Ctrl/⌘ + Z", action: "Undo" },
  { keys: "Ctrl/⌘ + Shift + Z or Y", action: "Redo" },
  { keys: "?", action: "Show or hide this list" },
];

export default function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-lg border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">Keyboard shortcuts</h2>
          <button
            type="button"
            autoFocus
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-zinc-300 text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            onClick={onClose}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <dl className="flex flex-col gap-2 text-sm">
          {SHORTCUTS.map((item) => (
            <div key={item.keys} className="flex items-start justify-between gap-4">
              <dd className="text-zinc-600 dark:text-zinc-400">{item.action}</dd>
              <dt className="shrink-0 rounded border border-zinc-300 px-1.5 py-0.5 font-mono text-xs dark:border-zinc-700">
                {item.keys}
              </dt>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
