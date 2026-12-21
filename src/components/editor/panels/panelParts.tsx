"use client";

/** Pieces the details panels share: their look, and a labelled switch. */

export const SECTION_TITLE = "text-xs font-semibold uppercase tracking-wide text-zinc-500";
export const PANEL = "flex flex-col gap-4 border-b border-zinc-200 p-4 dark:border-zinc-800";
export const FIELD_LABEL = "flex flex-col gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300";
export const FIELD =
  "rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm font-normal outline-none transition-colors placeholder:text-zinc-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-900";
export const ACTION_BUTTON =
  "rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:hover:bg-zinc-900";
export const DELETE_BUTTON =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950";

/** A labelled on/off switch. */
export function SwitchRow({
  title,
  hint,
  checked,
  onChange,
}: {
  title: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-sm text-zinc-700 dark:text-zinc-200">
      <span>
        {title}
        <span className="block text-xs text-zinc-500">{hint}</span>
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} className="peer sr-only" />
      <span
        aria-hidden
        className="relative h-5 w-9 shrink-0 rounded-full bg-zinc-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-zinc-900 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500/40 dark:bg-zinc-700 dark:peer-checked:bg-zinc-100 dark:after:bg-zinc-950"
      />
    </label>
  );
}

