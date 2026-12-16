// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ContextMenu, { MenuItem } from "@/components/editor/shared/ContextMenu";

afterEach(cleanup);

function openMenu(onClose = vi.fn(), at = { x: 20, y: 20 }) {
  render(
    <>
      <button type="button">Outside</button>
      <ContextMenu x={at.x} y={at.y} label="Test" onClose={onClose}>
        <MenuItem onSelect={() => {}}>First</MenuItem>
        <MenuItem disabled onSelect={() => {}}>
          Skipped
        </MenuItem>
        <MenuItem onSelect={() => {}}>Second</MenuItem>
        <MenuItem onSelect={() => {}}>Third</MenuItem>
      </ContextMenu>
    </>,
  );
  return { menu: screen.getByRole("menu", { name: "Test" }), onClose };
}

const focused = () => document.activeElement?.textContent;

describe("ContextMenu", () => {
  it("focuses its first item that can be used", () => {
    openMenu();
    expect(focused()).toBe("First");
  });

  it("moves with the arrow keys (round the ends, past disabled items), Home and End", () => {
    const { menu } = openMenu();
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(focused()).toBe("Second");
    fireEvent.keyDown(menu, { key: "End" });
    expect(focused()).toBe("Third");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(focused()).toBe("First");
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(focused()).toBe("Third");
    fireEvent.keyDown(menu, { key: "Home" });
    expect(focused()).toBe("First");
  });

  it("keeps the canvas's keys away while it's open", () => {
    const canvasKeys = vi.fn();
    window.addEventListener("keydown", canvasKeys);
    const { menu } = openMenu();
    fireEvent.keyDown(menu, { key: "Delete" });
    window.removeEventListener("keydown", canvasKeys);
    expect(canvasKeys).not.toHaveBeenCalled();
  });

  it("closes by Esc (saying it was the keyboard), Tab, or a press elsewhere, but not a press inside", () => {
    const { menu, onClose } = openMenu();
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(onClose).toHaveBeenLastCalledWith(true);
    fireEvent.keyDown(menu, { key: "Tab" });
    expect(onClose).toHaveBeenLastCalledWith(false);
    onClose.mockClear();
    fireEvent.pointerDown(screen.getByText("Second"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByText("Outside"));
    expect(onClose).toHaveBeenCalledWith(false);
  });

  it("closes when the window scrolls, resizes or loses focus", () => {
    const { onClose } = openMenu();
    for (const type of ["wheel", "resize", "blur"]) window.dispatchEvent(new Event(type));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("stays inside the window near its edges", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 200, height: 300 } as DOMRect);
    const { menu } = openMenu(vi.fn(), { x: window.innerWidth - 10, y: window.innerHeight - 10 });
    vi.restoreAllMocks();
    expect(parseFloat(menu.style.left)).toBe(window.innerWidth - 200 - 8);
    expect(parseFloat(menu.style.top)).toBe(window.innerHeight - 300 - 8);
  });
});
