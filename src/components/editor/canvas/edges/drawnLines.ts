import { useEffect, useLayoutEffect, useMemo } from "react";
import { create } from "zustand";
import type { Position } from "@/lib/diagram/types";
import { hoppedPath, hopsAgainst, indexUprights, type UprightIndex } from "@/lib/diagram/layout/hops";

/**
 * The corners of every right-angled line on the canvas as drawn, by connection id, so each line can hop over the
 * others where they cross (`layout/hops.ts`). Kept outside the diagram: it's what's on screen, not part of the file.
 */
export const useDrawnLines = create<{ lines: Record<string, readonly Position[]> }>()(() => ({ lines: {} }));

// Lines change together (a moved component moves all its lines): their changes are gathered and shared in one go,
// so the other lines work out their hops once, not once for each line that moved.
let pending: Record<string, readonly Position[] | null> | null = null;

function flush() {
  const changes = pending;
  pending = null;
  if (!changes) return;
  const next = { ...useDrawnLines.getState().lines };
  for (const [id, points] of Object.entries(changes)) {
    if (points) next[id] = points;
    else delete next[id];
  }
  useDrawnLines.setState({ lines: next });
}

/** Records a line's corners, or forgets the line (`null`: unmounted, or not drawn in right angles). */
export function setDrawnLine(id: string, points: readonly Position[] | null) {
  const current = pending && id in pending ? pending[id] : (useDrawnLines.getState().lines[id] ?? null);
  if (current === points) return;
  if (!pending) {
    pending = {};
    queueMicrotask(flush);
  }
  pending[id] = points;
}

// The upright runs of every line, indexed once per change and searched by each line.
const indexCache = new WeakMap<object, UprightIndex>();

function uprightsOf(lines: Record<string, readonly Position[]>): UprightIndex {
  let index = indexCache.get(lines);
  if (!index) {
    index = indexUprights(lines);
    indexCache.set(lines, index);
  }
  return index;
}

/**
 * The path of line `id` with a hop where it crosses each of the others, or "" when it crosses none (then the line is
 * drawn as usual). A string, so a line redraws only when its own path changes, not whenever any line moves.
 * `corner` is the rounding of its corners.
 */
export function hoppedLine(lines: Record<string, readonly Position[]>, id: string, corner: number): string {
  const own = lines[id];
  if (!own) return "";
  const hops = hopsAgainst(own, uprightsOf(lines), id, corner);
  return hops.size ? hoppedPath(own, corner, hops) : "";
}

/**
 * A right-angled line's path with its hops: shares the line's corners (before paint, so a moved line and its hops are
 * drawn together) and returns its hopped path, or "" when it crosses nothing or isn't right-angled.
 * `corners` is the line's corners as JSON ("" for a line that isn't right-angled): a string, so the line's own
 * geometry is never handed out to be changed, and an unchanged line doesn't count as a change.
 */
export function useHoppedPath(id: string, corners: string, corner: number): string {
  const points = useMemo(() => (corners ? (JSON.parse(corners) as Position[]) : null), [corners]);
  useLayoutEffect(() => setDrawnLine(id, points), [id, points]);
  useEffect(() => () => setDrawnLine(id, null), [id]);
  const hopped = useDrawnLines((state) => hoppedLine(state.lines, id, corner));
  return hopped;
}
