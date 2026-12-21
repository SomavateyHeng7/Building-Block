"use client";

import { useRegisterCommands } from "../shared/commands";
import { useCallback, useEffect, useRef, useState } from "react";
import { Panel, useReactFlow, useStore } from "@xyflow/react";
import { useDiagramStore } from "@/lib/diagram/store";
import ContextMenu, { MENU_ITEM, MENU_KEYS, MENU_GROUP, modKey } from "../shared/ContextMenu";
import { Icon } from "../shared/Icon";

/** The canvas's zoom range (React Flow's `minZoom` and `maxZoom`). */
export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 2;
/** Visio's zoom list, within the canvas's range. */
const PRESETS = [0.5, 0.75, 1, 1.5, 2];
const DURATION = 200;

/**
 * Zooming the canvas, shared by the zoom bar, the keyboard and the right-click menu, as in Visio: in and out a step,
 * to a set percentage (centred on what's on screen), to fit everything, or to fit the selection.
 */
export function useZoomActions() {
  const { zoomIn, zoomOut, zoomTo, fitView } = useReactFlow();
  const fitAll = useCallback(() => void fitView({ padding: 0.15, maxZoom: 1.25, duration: DURATION }), [fitView]);
  const fitSelection = useCallback(() => {
    const ids = useDiagramStore.getState().selectedNodeIds;
    if (!ids.length) return fitAll();
    void fitView({ nodes: ids.map((id) => ({ id })), padding: ids.length > 2 ? 0.25 : 0.6, maxZoom: 1.25, duration: DURATION });
  }, [fitView, fitAll]);
  return {
    zoomIn: useCallback(() => void zoomIn({ duration: DURATION }), [zoomIn]),
    zoomOut: useCallback(() => void zoomOut({ duration: DURATION }), [zoomOut]),
    zoomTo: useCallback((level: number) => void zoomTo(level, { duration: DURATION }), [zoomTo]),
    fitAll,
    fitSelection,
  };
}

/** Typing, a dialog or a menu keeps its keys (the same rule as the editor's other shortcuts). */
function ignoreKeysFrom(target: EventTarget | null) {
  return !!(target as HTMLElement | null)?.closest?.(
    "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='alertdialog'], [role='menu']",
  );
}

/**
 * The zoom shortcuts: Ctrl/⌘ + and − zoom in and out, Ctrl/⌘ 0 shows the actual size (100%), Shift+1 fits everything
 * and Shift+2 fits the selection. They stop the browser zooming the whole page, which is what Ctrl + would do.
 */
export function ZoomKeys() {
  const actions = useZoomActions();
  const mod = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
  useRegisterCommands("zoom", [
    { id: "zoom-in", label: "Zoom in", group: "View", keys: `${mod}+`, run: actions.zoomIn },
    { id: "zoom-out", label: "Zoom out", group: "View", keys: `${mod}−`, run: actions.zoomOut },
    { id: "zoom-100", label: "Actual size (100%)", group: "View", keys: `${mod}0`, words: "zoom reset", run: () => actions.zoomTo(1) },
    { id: "fit-all", label: "Zoom to fit everything", group: "View", keys: "⇧1", words: "fit view", run: actions.fitAll },
    { id: "fit-selection", label: "Zoom to the selection", group: "View", keys: "⇧2", words: "fit", run: actions.fitSelection },
  ]);
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || ignoreKeysFrom(event.target)) return;
      const zoom = latest.current;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && (event.key === "=" || event.key === "+")) zoom.zoomIn();
      else if (mod && (event.key === "-" || event.key === "_")) zoom.zoomOut();
      else if (mod && !event.shiftKey && event.key === "0") zoom.zoomTo(1);
      // By the key, not the character: Shift+1 types "!" (or another sign on other layouts).
      else if (!mod && event.shiftKey && event.code === "Digit1") zoom.fitAll();
      else if (!mod && event.shiftKey && event.code === "Digit2") zoom.fitSelection();
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
  return null;
}

const BUTTON =
  "inline-flex h-8 min-w-8 items-center justify-center px-1.5 text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-40 dark:text-zinc-200 dark:hover:bg-zinc-800 pointer-coarse:h-10 pointer-coarse:min-w-10";

/**
 * The zoom bar at the bottom left of the canvas, in place of React Flow's controls: −, the zoom as a percentage
 * (a menu of Visio's zoom levels and the fits), + and fit. The percentage is the one thing the old controls didn't show.
 */
export function ZoomBar() {
  const zoom = useStore((state) => state.transform[2]);
  const { zoomIn, zoomOut, zoomTo, fitAll, fitSelection } = useZoomActions();
  const hasSelection = useDiagramStore((state) => state.selectedNodeIds.length > 0);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const percentButton = useRef<HTMLButtonElement>(null);
  const percent = Math.round(zoom * 100);
  const mod = modKey();

  function choose(action: () => void) {
    setMenu(null);
    percentButton.current?.focus();
    action();
  }

  return (
    <Panel position="bottom-left" className="!m-3">
      <div
        role="group"
        aria-label="Zoom"
        className="flex items-center divide-x divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-950"
      >
        <button type="button" className={BUTTON} onClick={zoomOut} disabled={zoom <= MIN_ZOOM + 0.001} aria-label="Zoom out" title={`Zoom out (${mod}−)`}>
          <Icon name="minus" />
        </button>
        <button
          ref={percentButton}
          type="button"
          className={`${BUTTON} w-14 text-xs font-medium tabular-nums`}
          aria-haspopup="menu"
          aria-expanded={!!menu}
          aria-label={`Zoom ${percent}%, choose a zoom level`}
          title="Choose a zoom level"
          onClick={(event) => {
            if (menu) return setMenu(null);
            const box = event.currentTarget.getBoundingClientRect();
            setMenu({ x: box.left, y: box.top - 4 });
          }}
        >
          {percent}%
        </button>
        <button type="button" className={BUTTON} onClick={zoomIn} disabled={zoom >= MAX_ZOOM - 0.001} aria-label="Zoom in" title={`Zoom in (${mod}+)`}>
          <Icon name="plus" />
        </button>
        <button type="button" className={BUTTON} onClick={fitAll} aria-label="Fit everything" title="Fit everything (Shift+1)">
          <Icon name="fit" />
        </button>
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          above
          focusChecked
          anchor={percentButton}
          width="w-52"
          label="Zoom"
          onClose={(byKeyboard) => {
            setMenu(null);
            if (byKeyboard) percentButton.current?.focus();
          }}
        >
          {PRESETS.map((level) => (
            <button
              key={level}
              type="button"
              role="menuitemradio"
              aria-checked={Math.abs(zoom - level) < 0.005}
              className={MENU_ITEM}
              onClick={() => choose(() => zoomTo(level))}
            >
              {Math.round(level * 100)}%
              <span className="flex items-center gap-2">
                {level === 1 && <span className={MENU_KEYS}>{mod}0</span>}
                {Math.abs(zoom - level) < 0.005 && <span aria-hidden className="text-blue-600">✓</span>}
              </span>
            </button>
          ))}
          <div className={MENU_GROUP}>
            <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => choose(fitAll)}>
              Fit everything <span className={MENU_KEYS}>Shift+1</span>
            </button>
            <button type="button" role="menuitem" className={MENU_ITEM} disabled={!hasSelection} onClick={() => choose(fitSelection)}>
              Fit selection <span className={MENU_KEYS}>Shift+2</span>
            </button>
          </div>
        </ContextMenu>
      )}
    </Panel>
  );
}
