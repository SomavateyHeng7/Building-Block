// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import CanvasMenu, { closeCanvasMenu, openCanvasMenu, useCanvasMenu } from "@/components/editor/canvas/CanvasMenu";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";

const store = () => useDiagramStore.getState();
const view = () => getActiveSection(store().diagram);
const viewId = () => store().diagram.activeSectionId;

beforeEach(() => {
  store().loadDiagram(createBlankDiagram());
  closeCanvasMenu();
});
afterEach(() => {
  act(() => closeCanvasMenu());
  cleanup();
});

function show(kind: "node" | "pane", at = { x: 400, y: 300 }, onView = viewId()) {
  render(
    <ReactFlowProvider>
      <CanvasMenu view={viewId()} />
    </ReactFlowProvider>,
  );
  act(() => openCanvasMenu(kind, 50, 50, at, onView));
}

const items = () => [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
const item = (name: string | RegExp) => screen.getByRole("menuitem", { name }) as HTMLButtonElement;

describe("the empty canvas's menu", () => {
  it("offers paste, adding things, tidying, select all and fit; paste needs something copied, and an empty canvas has nothing to select", () => {
    show("pane");
    expect(items().map((button) => button.textContent?.replace(/(⌘|Ctrl\+).*|Shift\+1|[BCT]$/, "").trim())).toEqual([
      "Paste here",
      "Add component here",
      "Add container here",
      "Add text here",
      "Add line here",
      "Add legend box here",
      "Tidy left to right",
      "Tidy top to bottom",
      "Thorough layout",
      "Select all",
      "Fit everything",
    ]);
    expect(item(/Paste here/).disabled).toBe(true);
    expect(item(/Select all/).disabled).toBe(true);
  });

  it("adds a component centred on the point, in one undo step, and closes", () => {
    show("pane", { x: 400, y: 300 });
    fireEvent.click(item(/Add component here/));
    expect(useCanvasMenu.getState().kind).toBeNull();
    const [block] = view().nodes;
    expect(block.type).toBe("block");
    expect(block.position).toEqual({ x: 330, y: 272 });
    store().undo();
    expect(view().nodes).toHaveLength(0);
  });

  it("adds a legend box where it was opened", () => {
    show("pane", { x: 120, y: 80 });
    fireEvent.click(item("Add legend box here"));
    const [legend] = view().nodes;
    expect(legend.type).toBe("text");
    expect(legend.position).toEqual({ x: 120, y: 80 });
  });

  it("isn't shown on another view than the one it was opened on", () => {
    show("pane", { x: 0, y: 0 }, "some-other-tab");
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("a box's menu", () => {
  it("names one box, and offers what's done to it", () => {
    store().addBlock({ x: 0, y: 0 });
    show("node");
    const menu = screen.getByRole("menu");
    expect(menu.getAttribute("aria-label")).toBe(view().nodes[0].data.label);
    for (const name of [/Open internal design/, /Rename/, "Details", /Cut/, /^Copy(?! style)/, /Duplicate/, /Copy style/, /Paste style/, /Bring to front/, /Send to back/, /Group in container/, /^Lock$/, /Zoom to this/, /^Delete/]) {
      expect(item(name)).toBeTruthy();
    }
    // A component on the canvas, not in a container: nothing to ungroup.
    expect(screen.queryByRole("menuitem", { name: /Ungroup/ })).toBeNull();
  });

  it("counts several boxes and deletes them together", () => {
    store().addBlock({ x: 0, y: 0 });
    const a = store().selectedNodeIds[0];
    store().addBlock({ x: 300, y: 0 });
    store().setSelection([a, store().selectedNodeIds[0]]);
    show("node");
    expect(screen.getByRole("menu").getAttribute("aria-label")).toBe("2 items");
    expect(screen.queryByRole("menuitem", { name: /Rename/ })).toBeNull();
    fireEvent.click(item(/Delete 2 items/));
    expect(view().nodes).toHaveLength(0);
  });

  it("copies, then pastes at the point it was opened", () => {
    store().addBlock({ x: 0, y: 0 });
    show("node", { x: 500, y: 400 });
    fireEvent.click(item(/^Copy(?! style)/));
    act(() => openCanvasMenu("node", 50, 50, { x: 500, y: 400 }, viewId()));
    fireEvent.click(item(/Paste here/));
    expect(view().nodes.map((node) => node.position)).toContainEqual({ x: 500, y: 400 });
  });

  it("offers Fit to contents and Tidy layout on a container only when it holds something", () => {
    store().addContainer({ x: 0, y: 0 });
    show("node");
    expect(item("Fit to contents").disabled).toBe(true);
    expect(item("Tidy layout").disabled).toBe(true);
    // Not a component: no internal design.
    expect(screen.queryByRole("menuitem", { name: /Open internal design/ })).toBeNull();
  });

  it("goes once nothing is selected", () => {
    store().addBlock({ x: 0, y: 0 });
    show("node");
    act(() => store().setSelection([]));
    expect(useCanvasMenu.getState().kind).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
