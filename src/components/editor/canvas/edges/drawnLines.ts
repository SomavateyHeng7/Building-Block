import { useEffect, useLayoutEffect, useMemo } from "react";
import { create } from "zustand";
import type { Position } from "@/lib/diagram/types";
import { hoppedPath, hopsAgainst, indexLines, type DrawnLine, type LineIndex } from "@/lib/diagram/layout/hops";

/**
 * Every line on the canvas as drawn, by connection id (corners, or points along a curve), so each line can hop over
 * the others where they cross (`layout/hops.ts`). Kept outside the diagram: it's what's on screen, not part of the file.
 */
export const useDrawnLines = create<{ lines: Record<string, DrawnLine> }>()(() => ({ lines: {} }));

// Lines change together (a moved component moves all its lines): their changes are gathered and shared in one go,
// so the other lines work out their hops once, not once for each line that moved.
let pending: Record<string, DrawnLine | null> | null = null;

function flush() {
  const changes = pending;
  pending = null;
  if (!changes) return;
  const next = { ...useDrawnLines.getState().lines };
  for (const [id, line] of Object.entries(changes)) {
    if (line) next[id] = line;
    else delete next[id];
  }
  useDrawnLines.setState({ lines: next });
}

/** Records a line as drawn, or forgets it (`null`: unmounted). */
export function setDrawnLine(id: string, line: DrawnLine | null) {
  const current = pending && id in pending ? pending[id] : (useDrawnLines.getState().lines[id] ?? null);
  if (current === line) return;
  if (!pending) {
    pending = {};
    queueMicrotask(flush);
  }
  pending[id] = line;
}

// Every line's pieces, indexed once per change and searched by each line.
const indexCache = new WeakMap<object, LineIndex>();

function indexOf(lines: Record<string, DrawnLine>): LineIndex {
  let index = indexCache.get(lines);
  if (!index) {
    index = indexLines(lines);
    indexCache.set(lines, index);
  }
  return index;
}

/**
 * The path of line `id` with a hop where it crosses each of the others, or "" when it crosses none (then the line is
 * drawn as usual). A string, so a line redraws only when its own path changes, not whenever any line moves.
 * `corner` is the rounding of its corners.
 */
export function hoppedLine(lines: Record<string, DrawnLine>, id: string, corner: number): string {
  const own = lines[id];
  if (!own?.hops) return "";
  const hops = hopsAgainst(own.points, indexOf(lines), id, corner);
  return hops.size ? hoppedPath(own.points, corner, hops) : "";
}

/**
 * A line's path with its hops: shares the line as drawn (before paint, so a moved line and its hops are drawn
 * together) and returns its hopped path, or "" when it crosses nothing or is a curve (`hops` false: it's only hopped
 * over). `corners` is the line's corners, or points along a curve, as JSON: a string, so the line's own geometry is
 * never handed out to be changed, and an unchanged line doesn't count as a change.
 */
export function useHoppedPath(id: string, corners: string, corner: number, hops: boolean): string {
  const line = useMemo(() => (corners ? { points: JSON.parse(corners) as Position[], hops } : null), [corners, hops]);
  useLayoutEffect(() => setDrawnLine(id, line), [id, line]);
  useEffect(() => () => setDrawnLine(id, null), [id]);
  const hopped = useDrawnLines((state) => hoppedLine(state.lines, id, corner));
  return hopped;
}
