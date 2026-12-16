// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { ZoomBar } from "@/components/editor/canvas/ZoomControls";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { useDiagramStore } from "@/lib/diagram/store";

const store = () => useDiagramStore.getState();

beforeEach(() => store().loadDiagram(createBlankDiagram()));
afterEach(cleanup);

function renderBar() {
  render(
    <ReactFlowProvider>
      <ZoomBar />
    </ReactFlowProvider>,
  );
  return screen.getByRole("button", { name: /^Zoom 100%/ });
}

describe("the zoom bar", () => {
  it("shows the zoom as a percentage, between zoom out, zoom in and fit", () => {
    const percent = renderBar();
    expect(percent.textContent).toBe("100%");
    for (const name of ["Zoom out", "Zoom in", "Fit everything"]) expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  it("opens a menu of zoom levels with the current one ticked and focused, and fits", () => {
    const percent = renderBar();
    fireEvent.click(percent);
    expect(percent.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("menu", { name: "Zoom" });
    const levels = [...menu.querySelectorAll('[role="menuitemradio"]')].map((item) => item.textContent?.match(/^\d+%/)?.[0]);
    expect(levels).toEqual(["50%", "75%", "100%", "150%", "200%"]);
    const current = screen.getByRole("menuitemradio", { name: /^100%/ });
    expect(current.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(current);
    expect(screen.getByRole("menuitem", { name: /Fit everything/ })).toBeTruthy();
  });

  it("can't fit the selection with nothing selected", () => {
    fireEvent.click(renderBar());
    expect((screen.getByRole("menuitem", { name: /Fit selection/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("closes the menu from its button, and Esc gives focus back to it", () => {
    const percent = renderBar();
    fireEvent.click(percent);
    fireEvent.click(percent);
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(percent);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(percent);
  });
});
