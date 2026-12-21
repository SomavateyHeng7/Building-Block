"use client";

import { layOutThoroughly } from "../shared/thoroughLayout";
import { useEffect } from "react";
import { create } from "zustand";
import { getActiveSection, hasClipboard, hasCopiedStyle, useDiagramStore } from "@/lib/diagram/store";
import { isSequenceSection } from "@/lib/diagram/factory";
import type { Position } from "@/lib/diagram/types";
import { requestDelete, ungroup } from "../shared/deletePrompt";
import { showDetails } from "../shared/detailsPanel";
import { toast } from "@/lib/editor/toast";
import ContextMenu, { MENU_GROUP, MenuItem, modKey, shiftKey } from "../shared/ContextMenu";
import { requestRename } from "./nodes/renameRequest";
import { useZoomActions } from "./ZoomControls";

/**
 * The right-click menu on boxes and on the empty canvas, as in Visio: what's done to shapes most often (rename,
 * cut, copy, paste, duplicate, order, group, delete) and, on the empty canvas, adding things where you clicked.
 * Every item is also a shortcut, shown at the right, so the menu teaches them. Screen state, not part of the file;
 * a line's own menu is `EdgeMenu`.
 */
interface MenuState {
  kind: "node" | "pane" | null;
  /** Where it opens, in window pixels. */
  x: number;
  y: number;
  /** The canvas point under the pointer, where Paste and Add put things. */
  at: Position;
  /** The view (tab or internal design) it was opened on: another view doesn't show it. */
  view: string;
}

export const useCanvasMenu = create<MenuState>()(() => ({ kind: null, x: 0, y: 0, at: { x: 0, y: 0 }, view: "" }));

export function openCanvasMenu(kind: "node" | "pane", x: number, y: number, at: Position, view: string) {
  useCanvasMenu.setState({ kind, x, y, at, view });
}

export function closeCanvasMenu() {
  if (useCanvasMenu.getState().kind) useCanvasMenu.setState({ kind: null });
}

/** The default sizes of what Add puts on the canvas, to centre it on the pointer. */
const BLOCK_HALF = { x: 70, y: 28 };
const CONTAINER_HALF = { x: 160, y: 32 };

export default function CanvasMenu({ view }: { view: string }) {
  const { kind, x, y, at, view: openedOn } = useCanvasMenu();
  const diagram = useDiagramStore((state) => state.diagram);
  const ids = useDiagramStore((state) => state.selectedNodeIds);
  const zoom = useZoomActions();
  // A box's menu goes once nothing is selected (Esc, a click elsewhere, the boxes deleted).
  useEffect(() => {
    if (kind === "node" && !ids.length) closeCanvasMenu();
  }, [kind, ids]);
  if (!kind || openedOn !== view) return null;

  // Actions are stable, so they're read without subscribing.
  const store = useDiagramStore.getState();
  const section = getActiveSection(diagram);
  if (isSequenceSection(section)) return null;
  const selected = section.nodes.filter((node) => ids.includes(node.id));
  const single = selected.length === 1 ? selected[0] : undefined;
  const mod = modKey();
  const shift = shiftKey();
  const canPaste = hasClipboard();
  const canPasteStyle = hasCopiedStyle();

  /** Closes the menu, gives focus back to the box it was for (when there is one), then does `action`. */
  function run(action: () => void) {
    closeCanvasMenu();
    if (kind === "node" && ids[0]) {
      document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(ids[0])}"]`)?.focus({ preventScroll: true });
    }
    action();
  }

  if (kind === "pane") {
    return (
      <ContextMenu x={x} y={y} label="Canvas" onClose={() => closeCanvasMenu()}>
        <MenuItem keys={`${mod}V`} disabled={!canPaste} title={canPaste ? undefined : "Copy something first"} onSelect={() => run(() => store.paste(at))}>
          Paste here
        </MenuItem>
        <div className={MENU_GROUP}>
          <MenuItem keys="B" onSelect={() => run(() => store.addBlock({ x: Math.round(at.x - BLOCK_HALF.x), y: Math.round(at.y - BLOCK_HALF.y) }))}>
            Add component here
          </MenuItem>
          <MenuItem keys="C" onSelect={() => run(() => store.addContainer({ x: Math.round(at.x - CONTAINER_HALF.x), y: Math.round(at.y - CONTAINER_HALF.y) }))}>
            Add container here
          </MenuItem>
          <MenuItem keys="T" onSelect={() => run(() => store.addText({ x: Math.round(at.x), y: Math.round(at.y) }))}>
            Add text here
          </MenuItem>
          <MenuItem onSelect={() => run(() => store.addFreeLine({ x: Math.round(at.x), y: Math.round(at.y) }))}>
            Add line here
          </MenuItem>
          <MenuItem onSelect={() => run(() => store.addLegendBox({ x: Math.round(at.x), y: Math.round(at.y) }))}>
            Add legend box here
          </MenuItem>
        </div>
        <div className={MENU_GROUP} role="group" aria-label="Tidy">
          <MenuItem disabled={!section.nodes.length} onSelect={() => run(() => store.tidyDiagram("LR"))}>
            Tidy left to right
          </MenuItem>
          <MenuItem disabled={!section.nodes.length} onSelect={() => run(() => store.tidyDiagram("TB"))}>
            Tidy top to bottom
          </MenuItem>
          <MenuItem disabled={!section.nodes.length} onSelect={() => run(() => void layOutThoroughly("LR"))}>
            Thorough layout
          </MenuItem>
        </div>
        <div className={MENU_GROUP}>
          <MenuItem keys={`${mod}A`} disabled={!section.nodes.length} onSelect={() => run(store.selectAll)}>
            Select all
          </MenuItem>
          <MenuItem keys="Shift+1" disabled={!section.nodes.length} onSelect={() => run(zoom.fitAll)}>
            Fit everything
          </MenuItem>
        </div>
      </ContextMenu>
    );
  }

  if (!selected.length) return null;
  const canOpenDesign = single?.type === "block" && !section.parent;
  const canGroup = selected.some((node) => node.type === "block");
  const canUngroup = selected.some((node) => node.type === "container" || !!node.parentId);
  // Visio's Rotate Left / Right turn shapes: components here, not containers or text.
  const hasComponents = selected.some((node) => node.type === "block");
  const container = single?.type === "container" ? single : undefined;
  const containerHasContents = !!container && section.nodes.some((node) => node.parentId === container.id);
  const count = selected.length;
  const allLocked = selected.every((node) => node.locked);
  const tidy = (direction: "LR" | "TB") => () =>
    !store.tidySelection(direction) && toast.info("Select boxes in the same container (or all outside containers) to tidy them");

  return (
    <ContextMenu x={x} y={y} label={count > 1 ? `${count} items` : (single?.data.label || "Item")} onClose={(byKeyboard) => (byKeyboard ? run(() => {}) : closeCanvasMenu())}>
      {canOpenDesign && (
        <MenuItem keys={`${mod}Enter`} onSelect={() => run(() => store.openDetail(single!.id))}>
          Open internal design
        </MenuItem>
      )}
      {single && (
        <MenuItem keys="F2" onSelect={() => run(() => requestRename(single.id))}>
          {single.type === "text" ? "Edit text" : "Rename"}
        </MenuItem>
      )}
      <MenuItem onSelect={() => run(() => showDetails())}>Details</MenuItem>

      <div className={MENU_GROUP}>
        <MenuItem
          keys={`${mod}X`}
          onSelect={() =>
            run(() => {
              store.copySelection();
              store.deleteNodes(ids, { withContents: true });
            })
          }
        >
          Cut
        </MenuItem>
        <MenuItem keys={`${mod}C`} onSelect={() => run(store.copySelection)}>
          Copy
        </MenuItem>
        <MenuItem keys={`${mod}V`} disabled={!canPaste} title={canPaste ? undefined : "Copy something first"} onSelect={() => run(() => store.paste(at))}>
          Paste here
        </MenuItem>
        <MenuItem keys={`${mod}D`} onSelect={() => run(store.duplicateSelection)}>
          Duplicate
        </MenuItem>
      </div>

      <div className={MENU_GROUP} role="group" aria-label="Style">
        {single && (
          <MenuItem keys={`${mod}${shift}C`} onSelect={() => run(() => store.copyStyle())}>
            Copy style
          </MenuItem>
        )}
        <MenuItem
          keys={`${mod}${shift}V`}
          disabled={!canPasteStyle}
          title={canPasteStyle ? undefined : "Copy a box's or a line's style first"}
          onSelect={() => run(() => store.pasteStyle())}
        >
          Paste style
        </MenuItem>
      </div>

      <div className={MENU_GROUP} role="group" aria-label="Order">
        <MenuItem keys={`${mod}${shift}]`} onSelect={() => run(() => store.restackSelection("front"))}>
          Bring to front
        </MenuItem>
        <MenuItem keys={`${mod}${shift}[`} onSelect={() => run(() => store.restackSelection("back"))}>
          Send to back
        </MenuItem>
      </div>

      <div className={MENU_GROUP} role="group" aria-label="Protection">
        <MenuItem onSelect={() => run(() => store.setLocked(ids, !allLocked))}>{allLocked ? "Unlock" : "Lock"}</MenuItem>
        {count > 1 && <MenuItem onSelect={() => run(tidy("LR"))}>Tidy selection left to right</MenuItem>}
        {count > 1 && <MenuItem onSelect={() => run(tidy("TB"))}>Tidy selection top to bottom</MenuItem>}
      </div>

      {hasComponents && (
        <div className={MENU_GROUP} role="group" aria-label="Rotate">
          <MenuItem onSelect={() => run(() => store.rotateNodes(ids, 90))}>Rotate right</MenuItem>
          <MenuItem onSelect={() => run(() => store.rotateNodes(ids, -90))}>Rotate left</MenuItem>
        </div>
      )}

      {(canGroup || canUngroup || container) && (
        <div className={MENU_GROUP}>
          {canGroup && (
            <MenuItem
              keys={`${mod}G`}
              onSelect={() => run(() => !store.groupNodes(ids) && toast.info("Select one or more components to group"))}
            >
              Group in container
            </MenuItem>
          )}
          {canUngroup && (
            <MenuItem keys={`${mod}${shift}G`} onSelect={() => run(() => ungroup(ids))}>
              Ungroup
            </MenuItem>
          )}
          {container && (
            <>
              <MenuItem disabled={!containerHasContents} onSelect={() => run(() => store.fitContainer(container.id))}>
                Fit to contents
              </MenuItem>
              <MenuItem disabled={!containerHasContents} onSelect={() => run(() => store.tidyContainer(container.id))}>
                Tidy layout
              </MenuItem>
            </>
          )}
        </div>
      )}

      <div className={MENU_GROUP}>
        <MenuItem keys="Shift+2" onSelect={() => run(zoom.fitSelection)}>
          Zoom to {count > 1 ? "selection" : "this"}
        </MenuItem>
        <MenuItem danger keys="Delete" onSelect={() => run(() => requestDelete(ids))}>
          {count > 1 ? `Delete ${count} items` : "Delete"}
        </MenuItem>
      </div>
    </ContextMenu>
  );
}
