"use client";

import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import type { ConnectionShape } from "@/lib/diagram/types";
import { startEditingEdge } from "./edgeEditing";

/**
 * The menu a connection opens on right-click (or the context-menu key, or Shift+F10, with it focused), as in Visio:
 * the things done to a line most often, without going to the details panel. Kept outside the diagram: it's what's on
 * screen, not part of the file.
 */
export const useEdgeMenu = create<{ id: string | null; x: number; y: number }>()(() => ({ id: null, x: 0, y: 0 }));

/** Opens the menu for connection `id` at a point on screen. */
export function openEdgeMenu(id: string, x: number, y: number) {
  useEdgeMenu.setState({ id, x, y });
}

export function closeEdgeMenu() {
  if (useEdgeMenu.getState().id) useEdgeMenu.setState({ id: null });
}

const ITEM =
  "flex w-full min-h-0 items-center justify-between gap-4 rounded-md px-2 py-1.5 text-left text-sm text-zinc-800 hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800";
const KEYS = "text-[11px] text-zinc-500";
const ROUTES: { shape: ConnectionShape; label: string }[] = [
  { shape: "step", label: "Right angles" },
  { shape: "curved", label: "Curved" },
  { shape: "straight", label: "Straight" },
];
/** Room kept between the menu and the window's edges. */
const MARGIN = 8;

export default function EdgeMenu() {
  const { id, x, y } = useEdgeMenu();
  const edge = useDiagramStore((state) => (id ? getActiveSection(state.diagram).edges?.find((candidate) => candidate.id === id) : undefined));
  const selectedEdgeId = useDiagramStore((state) => state.selectedEdgeId);
  const updateConnection = useDiagramStore((state) => state.updateConnection);
  const reverseConnection = useDiagramStore((state) => state.reverseConnection);
  const deleteConnections = useDiagramStore((state) => state.deleteConnections);
  const menu = useRef<HTMLDivElement>(null);
  const open = !!id && !!edge;

  // Gone with the line, or once another thing is selected.
  useEffect(() => {
    if (id && (!edge || selectedEdgeId !== id)) closeEdgeMenu();
  }, [id, edge, selectedEdgeId]);

  // Kept inside the window, then focused on its first item, so the keyboard can go straight on.
  useLayoutEffect(() => {
    const element = menu.current;
    if (!open || !element) return;
    const box = element.getBoundingClientRect();
    element.style.left = `${Math.max(MARGIN, Math.min(x, window.innerWidth - box.width - MARGIN))}px`;
    element.style.top = `${Math.max(MARGIN, Math.min(y, window.innerHeight - box.height - MARGIN))}px`;
    element.querySelector<HTMLElement>('[role^="menuitem"]:not([disabled])')?.focus();
  }, [open, x, y]);

  // Pressing elsewhere, scrolling, zooming or resizing closes it.
  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      if (!menu.current?.contains(event.target as Node)) closeEdgeMenu();
    }
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("wheel", closeEdgeMenu, { passive: true });
    window.addEventListener("resize", closeEdgeMenu);
    window.addEventListener("blur", closeEdgeMenu);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("wheel", closeEdgeMenu);
      window.removeEventListener("resize", closeEdgeMenu);
      window.removeEventListener("blur", closeEdgeMenu);
    };
  }, [open]);

  if (!open || !id || !edge) return null;
  const shape = edge.shape ?? "step";
  const moved = !!(edge.bend || edge.runs || edge.endRuns || edge.labelOffset);

  /** Closes the menu, gives focus back to the line, then does `action`. */
  function run(action: () => void) {
    closeEdgeMenu();
    document.querySelector<HTMLElement>(`.react-flow__edge[data-id="${CSS.escape(id!)}"]`)?.focus({ preventScroll: true });
    action();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // The canvas's own keys (Delete, arrows, shortcuts) stay out of the way while the menu is open.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      run(() => {});
      return;
    }
    if (event.key === "Tab") {
      closeEdgeMenu();
      return;
    }
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "ArrowDown" ? (at + 1) % items.length
      : event.key === "ArrowUp" ? (at - 1 + items.length) % items.length
      : event.key === "Home" ? 0
      : event.key === "End" ? items.length - 1
      : -1;
    if (next < 0) return;
    event.preventDefault();
    items[next]?.focus();
  }

  return createPortal(
    <div
      ref={menu}
      role="menu"
      aria-label="Connection"
      className="fixed z-[300] w-56 rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
      style={{ left: x, top: y }}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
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
        disabled={!moved}
        title={moved ? undefined : "Nothing on this line has been moved"}
        onClick={() => run(() => updateConnection(id, { bend: undefined, runs: undefined, endRuns: undefined, labelOffset: undefined }, { ownStep: true }))}
      >
        Reset line
      </button>
      <button
        type="button"
        role="menuitem"
        className={`${ITEM} mt-1 border-t border-zinc-200 pt-2 text-red-600 dark:border-zinc-700 dark:text-red-400`}
        onClick={() => run(() => deleteConnections([id]))}
      >
        Delete <span className={KEYS}>Delete</span>
      </button>
    </div>,
    document.body,
  );
}
