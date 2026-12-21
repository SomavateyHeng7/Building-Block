"use client";

import { create } from "zustand";

/**
 * How the canvas is shown while editing: the grid, snapping to it, and the rulers. Kept for the person on this
 * device (like Visio's View settings), not in the diagram file, and never in exports.
 */
export type GridLook = "dots" | "lines" | "off";
export const GRID_SIZES = [8, 10, 16, 20, 24, 32, 40, 48] as const;

export interface CanvasPrefs {
  grid: GridLook;
  /** Canvas pixels between grid lines. */
  gridSize: number;
  /** Dragged and dropped boxes' top-left corners land on the grid (Alt moves freely). */
  snapToGrid: boolean;
  rulers: boolean;
}

const KEY = "building-block:canvas-view";
const DEFAULTS: CanvasPrefs = { grid: "dots", gridSize: 16, snapToGrid: false, rulers: false };

function load(): CanvasPrefs {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<CanvasPrefs>;
    return {
      grid: saved.grid === "lines" || saved.grid === "off" ? saved.grid : "dots",
      gridSize: GRID_SIZES.includes(saved.gridSize as (typeof GRID_SIZES)[number]) ? saved.gridSize! : DEFAULTS.gridSize,
      snapToGrid: saved.snapToGrid === true,
      rulers: saved.rulers === true,
    };
  } catch {
    return DEFAULTS;
  }
}

export const useCanvasPrefs = create<CanvasPrefs>()(() => DEFAULTS);

let loaded = false;
/** Reads what was saved on this device; called once the editor is in the browser (so the server render matches). */
export function loadCanvasPrefs() {
  if (loaded) return;
  loaded = true;
  useCanvasPrefs.setState(load());
}

export function setCanvasPrefs(patch: Partial<CanvasPrefs>) {
  useCanvasPrefs.setState(patch);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(useCanvasPrefs.getState()));
  } catch {
    // Private windows can refuse storage; the setting still holds until the page closes.
  }
}
