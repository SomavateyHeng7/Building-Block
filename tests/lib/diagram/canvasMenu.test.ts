import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { getActiveSection, hasClipboard, useDiagramStore } from "@/lib/diagram/store";
import { absolutePosition } from "@/lib/diagram/layout/layout";

const store = () => useDiagramStore.getState();
const view = () => getActiveSection(store().diagram);

beforeEach(() => {
  vi.stubGlobal("window", {});
  store().loadDiagram(createBlankDiagram());
});

describe("paste at a point (the right-click menu's Paste here)", () => {
  it("puts the top-left of what was copied at the point, keeping the boxes' places relative to each other", () => {
    store().addBlock({ x: 100, y: 100 });
    const a = store().selectedNodeIds[0];
    store().addBlock({ x: 300, y: 160 });
    const b = store().selectedNodeIds[0];
    store().addConnection({ source: a, target: b });
    store().setSelection([a, b]);
    store().copySelection();
    expect(hasClipboard()).toBe(true);

    store().paste({ x: 1000, y: 500 });
    const pasted = store().selectedNodeIds.map((id) => view().nodes.find((node) => node.id === id)!);
    expect(pasted.map((node) => node.position)).toEqual([
      { x: 1000, y: 500 },
      { x: 1200, y: 560 },
    ]);
    // The connection between them comes too.
    expect(view().edges?.filter((edge) => pasted.some((node) => node.id === edge.source))).toHaveLength(1);
  });

  it("drops what's pasted into the container under the point", () => {
    store().addContainer({ x: 0, y: 0 });
    const box = view().nodes.find((node) => node.type === "container")!;
    store().addBlock({ x: 600, y: 600 });
    const loose = store().selectedNodeIds[0];
    store().copySelection();

    store().paste({ x: box.position.x + 40, y: box.position.y + 60 });
    const pasted = view().nodes.find((node) => node.id === store().selectedNodeIds[0])!;
    expect(pasted.id).not.toBe(loose);
    expect(pasted.parentId).toBe(box.id);
    expect(pasted.data.kind === "block" && pasted.data.containerId).toBe(box.id);
    const at = absolutePosition(pasted, view().nodes);
    expect(at.x).toBeGreaterThanOrEqual(box.position.x);
    expect(at.y).toBeGreaterThanOrEqual(box.position.y);
  });

  it("is one undo step", () => {
    store().addBlock({ x: 0, y: 0 });
    store().copySelection();
    const before = view().nodes.length;
    store().paste({ x: 400, y: 400 });
    expect(view().nodes.length).toBe(before + 1);
    store().undo();
    expect(view().nodes.length).toBe(before);
  });
});

describe("bring to front / send to back", () => {
  it("restacks the selection as one undo step, and does nothing when it's already there", () => {
    store().addBlock({ x: 0, y: 0 });
    const a = store().selectedNodeIds[0];
    store().addBlock({ x: 20, y: 20 });
    store().setSelection([a]);
    store().restackSelection("front");
    expect(view().nodes.find((node) => node.id === a)!.zIndex).toBe(1);

    const diagram = store().diagram;
    store().restackSelection("front");
    expect(store().diagram).toBe(diagram);

    store().undo();
    expect(view().nodes.find((node) => node.id === a)!.zIndex).toBeUndefined();
  });
});
