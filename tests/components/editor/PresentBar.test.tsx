// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import PresentBar from "@/components/editor/PresentBar";
import { presentTab, startPresenting, stopPresenting, usePresentation } from "@/components/editor/shared/presentation";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";

const store = () => useDiagramStore.getState();
const active = () => getActiveSection(store().diagram);
const tabNames = () => store().diagram.sections.map((section) => section.name);

beforeEach(() => {
  store().loadDiagram(createBlankDiagram());
  store().addSection("Transition");
  store().addSection("Target");
  store().setActiveSection(store().diagram.sections[0].id);
  stopPresenting();
});
afterEach(() => {
  act(() => stopPresenting());
  cleanup();
});

describe("presenting", () => {
  it("clears the selection, closes an internal design to its tab, and changes nothing in the file", () => {
    store().addBlock({ x: 0, y: 0 });
    const block = store().selectedNodeIds[0];
    store().openDetail(block);
    store().addBlock({ x: 0, y: 0 });
    expect(active().parent).toBeTruthy();
    const canUndo = store().past.length;
    startPresenting();
    expect(usePresentation.getState().presenting).toBe(true);
    expect(store().selectedNodeIds).toEqual([]);
    expect(store().selectedEdgeId).toBeNull();
    expect(active().parent).toBeFalsy();
    expect(store().past.length).toBe(canUndo);
    stopPresenting();
    expect(usePresentation.getState().presenting).toBe(false);
  });

  it("moves between tabs, staying in bounds", () => {
    startPresenting();
    presentTab(-1);
    expect(active().name).toBe(tabNames()[0]);
    presentTab(1);
    presentTab(1);
    presentTab(1);
    expect(active().name).toBe("Target");
    presentTab("first");
    expect(active().name).toBe(tabNames()[0]);
    presentTab("last");
    expect(active().name).toBe("Target");
  });
});

describe("PresentBar", () => {
  it("names the tab and where it is, goes back and on, and stops", () => {
    act(() => startPresenting());
    render(<PresentBar />);
    const back = screen.getByRole("button", { name: "Previous tab" }) as HTMLButtonElement;
    const next = screen.getByRole("button", { name: "Next tab" }) as HTMLButtonElement;
    expect(screen.getByRole("toolbar", { name: "Presentation" }).textContent).toContain("1 / 3");
    expect(back.disabled).toBe(true);
    fireEvent.click(next);
    fireEvent.click(next);
    expect(screen.getByRole("toolbar").textContent).toContain("Target3 / 3");
    expect(next.disabled).toBe(true);
    fireEvent.click(back);
    expect(active().name).toBe("Transition");
    fireEvent.click(screen.getByRole("button", { name: "Exit" }));
    expect(usePresentation.getState().presenting).toBe(false);
  });

  it("doesn't count tabs when there's only one", () => {
    store().loadDiagram(createBlankDiagram());
    render(<PresentBar />);
    expect(screen.getByRole("toolbar").textContent).not.toMatch(/\d \/ \d/);
  });
});
