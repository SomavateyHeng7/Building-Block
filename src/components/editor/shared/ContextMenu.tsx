"use client";

import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

/**
 * The shell of the canvas's right-click menus (a line, a box, the empty canvas), as in Visio: kept inside the window,
 * focused on its first item so the keyboard can go straight on, ↑ ↓ Home End to move, Esc to close (giving focus
 * back), and closed by pressing elsewhere, scrolling, zooming or resizing. The menus themselves are screen state, not
 * part of the diagram.
 */

export const MENU_ITEM =
  "flex w-full min-h-0 items-center justify-between gap-4 rounded-md px-2 py-1.5 text-left text-sm text-zinc-800 hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800";
/** The shortcut shown at the right of an item. */
export const MENU_KEYS = "text-[11px] text-zinc-500";
/** A rule between groups of items. */
export const MENU_GROUP = "my-1 border-t border-zinc-200 pt-1 dark:border-zinc-700";
export const MENU_DANGER = "text-red-600 dark:text-red-400";

/** Room kept between the menu and the window's edges. */
const MARGIN = 8;

const onMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** "⌘" on a Mac, "Ctrl+" elsewhere, for the shortcuts menus show. */
export function modKey(): string {
  return onMac() ? "⌘" : "Ctrl+";
}

/** "⇧" on a Mac, "Shift+" elsewhere, to go with `modKey`. */
export function shiftKey(): string {
  return onMac() ? "⇧" : "Shift+";
}

export function MenuItem({
  onSelect,
  keys,
  disabled,
  title,
  danger,
  children,
}: {
  onSelect: () => void;
  keys?: string;
  disabled?: boolean;
  title?: string;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`${MENU_ITEM} ${danger ? MENU_DANGER : ""}`}
      disabled={disabled}
      title={title}
      onClick={onSelect}
    >
      <span>{children}</span>
      {keys && <span className={MENU_KEYS}>{keys}</span>}
    </button>
  );
}

export default function ContextMenu({
  x,
  y,
  label,
  onClose,
  width = "w-56",
  above = false,
  focusChecked = false,
  anchor,
  children,
}: {
  /** Where it opens, in window pixels. */
  x: number;
  y: number;
  label: string;
  /** Called to close it; `byKeyboard` is true for Esc, when focus should go back to what the menu was for. */
  onClose: (byKeyboard: boolean) => void;
  width?: string;
  /** Opens upwards from (x, y), for a button at the bottom of the canvas. */
  above?: boolean;
  /** Focuses the ticked item instead of the first, for a list of choices such as zoom levels. */
  focusChecked?: boolean;
  /** The button that opens it: pressing it doesn't count as pressing elsewhere, so it can close the menu itself. */
  anchor?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const box = element.getBoundingClientRect();
    element.style.left = `${Math.max(MARGIN, Math.min(x, window.innerWidth - box.width - MARGIN))}px`;
    const top = above ? y - box.height : y;
    element.style.top = `${Math.max(MARGIN, Math.min(top, window.innerHeight - box.height - MARGIN))}px`;
    const checked = focusChecked ? element.querySelector<HTMLElement>('[role^="menuitem"][aria-checked="true"]') : null;
    (checked ?? element.querySelector<HTMLElement>('[role^="menuitem"]:not([disabled])'))?.focus();
  }, [x, y, above, focusChecked]);

  useEffect(() => {
    const dismiss = () => close.current(false);
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !anchor?.current?.contains(target)) dismiss();
    }
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("wheel", dismiss, { passive: true });
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("wheel", dismiss);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [anchor]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // The canvas's own keys (Delete, arrows, shortcuts) stay out of the way while the menu is open.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close.current(true);
      return;
    }
    if (event.key === "Tab") {
      close.current(false);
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
      aria-label={label}
      className={`fixed z-[300] ${width} rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900`}
      style={{ left: x, top: y }}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {children}
    </div>,
    document.body,
  );
}
