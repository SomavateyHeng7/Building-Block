"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { getActiveSection, hasCopiedStyle, selectedEdgeIdsOf, useDiagramStore } from "@/lib/diagram/store";
import type { ConnectionShape } from "@/lib/diagram/types";
import { startEditingEdge } from "./edgeEditing";
import ContextMenu, { MENU_ITEM as ITEM, MENU_KEYS as KEYS, modKey, shiftKey } from "../../shared/ContextMenu";

/**
 * The menu a connection opens on right-click (or the context-menu key, or Shift+F10, with it focused), as in Visio:
 * the things done to a line most often, without going to the details panel. Kept outside the diagram: it's what's on
 * screen, not part of the file. The shell (placing, focus, keys, closing) is `ContextMenu`.
 */
export const useEdgeMenu = create<{ id: string | null; x: number; y: number }>()(() => ({ id: null, x: 0, y: 0 }));

/** Opens the menu for connection `id` at a point on screen. */
export function openEdgeMenu(id: string, x: number, y: number) {
  useEdgeMenu.setState({ id, x, y });
}

export function closeEdgeMenu() {
  if (useEdgeMenu.getState().id) useEdgeMenu.setState({ id: null });
}

const ROUTES: { shape: ConnectionShape; label: string }[] = [
  { shape: "step", label: "Right angles" },
  { shape: "curved", label: "Curved" },
  { shape: "straight", label: "Straight" },
];

export default function EdgeMenu() {
  const { id, x, y } = useEdgeMenu();
  const edge = useDiagramStore((state) => (id ? getActiveSection(state.diagram).edges?.find((candidate) => candidate.id === id) : undefined));
  const selectedEdgeId = useDiagramStore((state) => state.selectedEdgeId);
  const updateConnection = useDiagramStore((state) => state.updateConnection);
  const reverseConnection = useDiagramStore((state) => state.reverseConnection);
  const deleteConnections = useDiagramStore((state) => state.deleteConnections);
  // Opened on one of several selected lines, Delete removes them all, as the Delete key does.
  const together = useDiagramStore((state) => (id && selectedEdgeIdsOf(state).includes(id) ? selectedEdgeIdsOf(state).length : 1));
  const open = !!id && !!edge;

  // Gone with the line, or once another thing is selected.
  useEffect(() => {
    if (id && (!edge || selectedEdgeId !== id)) closeEdgeMenu();
  }, [id, edge, selectedEdgeId]);

  if (!open || !id || !edge) return null;
  const shape = edge.shape ?? "step";
  const moved = !!(edge.bend || edge.runs || edge.endRuns || edge.labelOffset);

  /** Closes the menu, gives focus back to the line, then does `action`. */
  function run(action: () => void) {
    closeEdgeMenu();
    document.querySelector<HTMLElement>(`.react-flow__edge[data-id="${CSS.escape(id!)}"]`)?.focus({ preventScroll: true });
    action();
  }

  return (
    <ContextMenu x={x} y={y} label="Connection" onClose={(byKeyboard) => (byKeyboard ? run(() => {}) : closeEdgeMenu())}>
      <button type="button" role="menuitem" className={ITEM} onClick={() => run(() => startEditingEdge(id))}>
        Type caption <span className={KEYS}>Enter</span>
      </button>
      <div role="group" aria-label="Route" className="my-1 border-y border-zinc-200 py-1 dark:border-zinc-700">
        {ROUTES.map((route) => (
          <button
            key={route.shape}
            type="button"
            role="menuitemradio"
            aria-checked={shape === route.shape}
            className={ITEM}
            onClick={() => run(() => shape !== route.shape && updateConnection(id, { shape: route.shape }, { ownStep: true }))}
          >
            {route.label}
            {shape === route.shape && <span aria-hidden className="text-blue-600">✓</span>}
          </button>
        ))}
      </div>
      <button type="button" role="menuitem" className={ITEM} onClick={() => run(() => reverseConnection(id))}>
        Reverse direction
      </button>
      <button
        type="button"
        role="menuitem"
        className={ITEM}
        onClick={() =>
          run(() => {
            // Copies this line's look even when other lines are selected with it.
            useDiagramStore.setState({ selectedNodeIds: [], selectedEdgeId: id });
            useDiagramStore.getState().copyStyle();
          })
        }
      >
        Copy style <span className={KEYS}>{modKey()}{shiftKey()}C</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={ITEM}
        disabled={!hasCopiedStyle()}
        title={hasCopiedStyle() ? undefined : "Copy a box's or a line's style first"}
        onClick={() => run(() => useDiagramStore.getState().pasteStyle())}
      >
        Paste style <span className={KEYS}>{modKey()}{shiftKey()}V</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={ITEM}
        disabled={!moved}
        title={moved ? undefined : "Nothing on this line has been moved"}
        onClick={() => run(() => updateConnection(id, { bend: undefined, runs: undefined, endRuns: undefined, runsShape: undefined, labelOffset: undefined }, { ownStep: true }))}
      >
        Reset line
      </button>
      <button
        type="button"
        role="menuitem"
        className={`${ITEM} mt-1 border-t border-zinc-200 pt-2 text-red-600 dark:border-zinc-700 dark:text-red-400`}
        onClick={() => run(() => deleteConnections(together > 1 ? selectedEdgeIdsOf(useDiagramStore.getState()) : [id]))}
      >
        {together > 1 ? `Delete ${together} lines` : "Delete"} <span className={KEYS}>Delete</span>
      </button>
    </ContextMenu>
  );
}
