// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import EdgeMenu, { closeEdgeMenu, openEdgeMenu, useEdgeMenu } from "@/components/editor/canvas/edges/EdgeMenu";
import { useEdgeEditing } from "@/components/editor/canvas/edges/edgeEditing";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";

const store = () => useDiagramStore.getState();
const edge = () => getActiveSection(store().diagram).edges?.[0];
let id: string;

beforeEach(() => {
  store().loadDiagram(createBlankDiagram());
  store().addBlock({ x: 0, y: 0 });
  const a = store().selectedNodeIds[0];
  store().addBlock({ x: 300, y: 0 });
  const b = store().selectedNodeIds[0];
  id = store().addConnection({ source: a, target: b })!;
  useEdgeEditing.setState({ id: null });
  closeEdgeMenu();
});
afterEach(() => {
  act(() => closeEdgeMenu());
  cleanup();
});

function openMenu() {
  render(<EdgeMenu />);
  act(() => openEdgeMenu(id, 100, 100));
  return screen.getByRole("menu", { name: "Connection" });
}

describe("EdgeMenu", () => {
  it("shows nothing until a line asks for it", () => {
    const { container } = render(<EdgeMenu />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("offers the line's actions, with its route checked and focus on the first item", () => {
    openMenu();
    const items = [...document.querySelectorAll('[role^="menuitem"]')];
    expect(items.map((item) => item.textContent)).toEqual([
      "Type caption Enter",
      "Right angles✓",
      "Curved",
      "Straight",
      "Reverse direction",
      expect.stringMatching(/^Copy style (⌘⇧|Ctrl\+Shift\+)C$/),
      expect.stringMatching(/^Paste style (⌘⇧|Ctrl\+Shift\+)V$/),
      "Reset line",
      "Delete Delete",
    ]);
    expect(screen.getByRole("menuitemradio", { name: /Right angles/ }).getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement?.textContent).toBe("Type caption Enter");
    // Nothing moved yet: nothing to reset.
    expect((screen.getByRole("menuitem", { name: "Reset line" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("changes the route as one undo step, and closes", () => {
    openMenu();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Curved" }));
    expect(edge()?.shape).toBe("curved");
    expect(useEdgeMenu.getState().id).toBeNull();
    store().undo();
    expect(edge()?.shape).toBeUndefined();
  });

  it("resets everything moved on the line, reverses it, and deletes it", () => {
    store().updateConnection(id, { runs: [10], endRuns: [5, 0], labelOffset: { x: 0, y: 20 } });
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Reset line" }));
    expect(edge()?.runs).toBeUndefined();
    expect(edge()?.endRuns).toBeUndefined();
    expect(edge()?.labelOffset).toBeUndefined();

    const { source, target } = edge()!;
    act(() => openEdgeMenu(id, 100, 100));
    fireEvent.click(screen.getByRole("menuitem", { name: "Reverse direction" }));
    expect(edge()).toMatchObject({ source: target, target: source });

    act(() => openEdgeMenu(id, 100, 100));
    fireEvent.click(screen.getByRole("menuitem", { name: /Delete/ }));
    expect(edge()).toBeUndefined();
  });

  it("starts typing the caption on the line", () => {
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /Type caption/ }));
    expect(useEdgeEditing.getState().id).toBe(id);
  });

  it("moves through its items with the arrow keys, and closes on Escape or a press elsewhere", () => {
    const menu = openMenu();
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Right angles✓");
    fireEvent.keyDown(menu, { key: "End" });
    expect(document.activeElement?.textContent).toBe("Delete Delete");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Type caption Enter");
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();

    act(() => openEdgeMenu(id, 100, 100));
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes when its line is no longer the selected one", () => {
    openMenu();
    act(() => store().setSelectedEdge(null));
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
