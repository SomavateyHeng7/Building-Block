import { useEffect, useRef } from "react";
import { create } from "zustand";

/**
 * Everything the command palette (Ctrl/⌘+K) can do. Parts of the editor that own an action (the toolbar's Export,
 * the palette's Add component, the zoom bar's Fit) register their commands while they're on screen, so the palette
 * runs the same code as the button and never offers something that isn't there.
 */
export type CommandGroup = "File" | "Edit" | "Insert" | "Arrange" | "View" | "Present" | "Help";

export interface Command {
  /** Unique across the editor. */
  id: string;
  label: string;
  group: CommandGroup;
  /** The shortcut, as shown: "Ctrl+S" or "⌘S". */
  keys?: string;
  /** Other words it should be found by ("download" for Export). */
  words?: string;
  /** Changes the diagram: left out in view mode and while presenting. */
  edits?: boolean;
  run: () => void;
}

type Source = () => Command[];

export const useCommandRegistry = create<{ sources: Record<string, Source> }>()(() => ({ sources: {} }));

/**
 * Offers `commands` in the palette while the calling component is mounted. They're read when the palette opens,
 * from the component's latest render, so they can depend on its state.
 */
export function useRegisterCommands(source: string, commands: Command[]) {
  const latest = useRef(commands);
  useEffect(() => {
    latest.current = commands;
  });
  useEffect(() => {
    useCommandRegistry.setState((state) => ({ sources: { ...state.sources, [source]: () => latest.current } }));
    return () =>
      useCommandRegistry.setState((state) => {
        const { [source]: _gone, ...rest } = state.sources;
        void _gone;
        return { sources: rest };
      });
  }, [source]);
}

/** Every registered command, in registration order, the first of any repeated id kept. */
export function registeredCommands(): Command[] {
  const seen = new Set<string>();
  return Object.values(useCommandRegistry.getState().sources)
    .flatMap((source) => source())
    .filter((command) => !seen.has(command.id) && seen.add(command.id));
}

function fold(value: string): string {
  return value.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * How well `query` matches `text` (higher is better), or 0 for no match. Every word typed has to start a word of
 * the text ("tid lef" finds "Tidy left to right") or, failing that, appear in it; the text's own start, then word
 * starts, rank first. Letters in order with gaps ("tlr") count too, below everything else.
 */
export function matchScore(text: string, query: string, extra = ""): number {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  const label = fold(text);
  const all = `${label} ${fold(extra)}`;
  const starts = all.split(/[^a-z0-9]+/).filter(Boolean);
  let score = 0;
  for (const word of words) {
    if (label.startsWith(word)) score += 40;
    else if (starts.some((start) => start.startsWith(word))) score += 25;
    else if (all.includes(word)) score += 10;
    else return words.length === 1 && initialsMatch(starts, word) ? 5 : 0;
  }
  // Shorter labels first among equals: "Undo" before "Undo all…".
  return score + Math.max(0, 10 - label.length / 8);
}

/** "tlr" for "Tidy left to right": letters in order, each starting a word. */
function initialsMatch(starts: string[], letters: string): boolean {
  let at = 0;
  for (const start of starts) if (at < letters.length && start[0] === letters[at]) at++;
  return at === letters.length && letters.length > 1;
}
