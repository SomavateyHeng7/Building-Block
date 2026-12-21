// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import CommandPalette from "@/components/editor/dialogs/CommandPalette";
import { goTo } from "@/components/editor/canvas/canvasFocus";
import { matchScore, registeredCommands, useCommandRegistry, useRegisterCommands } from "@/components/editor/shared/commands";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { useDiagramStore } from "@/lib/diagram/store";
import type { DiagramNode } from "@/lib/diagram/types";

vi.mock("@/components/editor/canvas/canvasFocus", () => ({ goTo: vi.fn() }));

const block = (id: string, label: string): DiagramNode => ({
  id,
  type: "block",
  position: { x: 0, y: 0 },
  size: { width: 100, height: 50 },
  data: { kind: "block", label, containerId: null },
});

function open(nodes: DiagramNode[] = []) {
  const diagram = createBlankDiagram();
  diagram.sections[0] = { ...diagram.sections[0], name: "Overview", nodes, edges: [] };
  diagram.sections.push({ id: "tab_b", name: "Payments", nodes: [], edges: [] });
  useDiagramStore.getState().loadDiagram(diagram);
}

const flush = () => act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
const type = (text: string) => fireEvent.change(screen.getByRole("combobox"), { target: { value: text } });
const options = () => screen.queryAllByRole("option").map((option) => option.textContent);

beforeEach(() => {
  vi.mocked(goTo).mockClear();
  useCommandRegistry.setState({ sources: {} });
});
afterEach(cleanup);

describe("matchScore", () => {
  it("finds word starts, then anywhere, then initials, and ranks the label's own start first", () => {
    expect(matchScore("Tidy left to right", "tid lef")).toBeGreaterThan(0);
    expect(matchScore("Tidy left to right", "tlr")).toBeGreaterThan(0);
    expect(matchScore("Export…", "download", "File download png")).toBeGreaterThan(0);
    expect(matchScore("Export…", "zebra")).toBe(0);
    expect(matchScore("Undo", "un")).toBeGreaterThan(matchScore("Run undo", "un"));
  });
});

describe("registered commands", () => {
  it("are offered while their component is mounted, with its latest state", () => {
    const run = vi.fn();
    const { rerender, unmount } = renderHook(({ label }) => useRegisterCommands("test", [{ id: "x", label, group: "View", run }]), {
      initialProps: { label: "First" },
    });
    expect(registeredCommands().map((command) => command.label)).toEqual(["First"]);
    rerender({ label: "Second" });
    expect(registeredCommands().map((command) => command.label)).toEqual(["Second"]);
    unmount();
    expect(registeredCommands()).toEqual([]);
  });
});

describe("CommandPalette", () => {
  it("runs the command picked with the keyboard, after closing", async () => {
    open();
    const run = vi.fn();
    useCommandRegistry.setState({ sources: { test: () => [{ id: "export", label: "Export…", group: "File", run }] } });
    const onClose = vi.fn();
    render(<CommandPalette readOnly={false} onClose={onClose} />);
    type("expo");
    expect(options()[0]).toContain("Export…");
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    expect(onClose).toHaveBeenCalled();
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("changes the diagram through the store's own commands, as one undo step", async () => {
    open([block("a", "Web"), block("b", "API")]);
    useDiagramStore.getState().setSelection(["a"]);
    render(<CommandPalette readOnly={false} onClose={() => {}} />);
    type("lock");
    fireEvent.click(screen.getByRole("option", { name: /Lock the selection/ }));
    await flush();
    const nodes = useDiagramStore.getState().diagram.sections[0].nodes;
    expect(nodes.find((node) => node.id === "a")?.locked).toBe(true);
    useDiagramStore.getState().undo();
    expect(useDiagramStore.getState().diagram.sections[0].nodes.find((node) => node.id === "a")?.locked).toBeUndefined();
  });

  it("goes to other tabs and to components by name", async () => {
    open([block("a", "Billing service")]);
    render(<CommandPalette readOnly={false} onClose={() => {}} />);
    type("pay");
    expect(options().some((text) => text?.startsWith("Payments"))).toBe(true);
    type("billing");
    fireEvent.click(screen.getByRole("option", { name: /Billing service/ }));
    await flush();
    expect(goTo).toHaveBeenCalledWith(expect.objectContaining({ kind: "node", id: "a" }));
  });

  it("leaves out commands that change the diagram in view mode", () => {
    open([block("a", "Web")]);
    useCommandRegistry.setState({
      sources: { test: () => [{ id: "zoom", label: "Zoom in", group: "View", run: () => {} }, { id: "imp", label: "Import…", group: "File", edits: true, run: () => {} }] },
    });
    render(<CommandPalette readOnly onClose={() => {}} />);
    const shown = options().join("|");
    expect(shown).toContain("Zoom in");
    expect(shown).not.toContain("Import…");
    expect(shown).not.toContain("Undo");
  });

  it("moves with the arrow keys, wrapping round, and closes on Escape", () => {
    open();
    const onClose = vi.fn();
    render(<CommandPalette readOnly={false} onClose={onClose} />);
    const box = screen.getByRole("combobox");
    const first = box.getAttribute("aria-activedescendant");
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(box.getAttribute("aria-activedescendant")).not.toBe(first);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.getAttribute("aria-activedescendant")).toBe(first);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
