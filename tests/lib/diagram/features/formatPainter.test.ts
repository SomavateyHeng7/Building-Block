import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { getActiveSection, hasCopiedStyle, useDiagramStore } from "@/lib/diagram/store";

const store = () => useDiagramStore.getState();
const view = () => getActiveSection(store().diagram);
const node = (id: string) => view().nodes.find((candidate) => candidate.id === id)!;
const edge = (id: string) => view().edges!.find((candidate) => candidate.id === id)!;

beforeEach(() => {
  vi.stubGlobal("window", {});
  store().loadDiagram(createBlankDiagram());
});

function block(colorKey?: string) {
  store().addBlock({ x: 0, y: 0 }, null, colorKey);
  return store().selectedNodeIds[0];
}

describe("copy and paste style (Format Painter)", () => {
  it("puts a component's colour and shape on others, not its name or details, in one undo step", () => {
    const keys = store().diagram.legend.map((entry) => entry.key);
    const from = block(keys[1]);
    store().updateNodeShape(from, "database");
    store().updateNodeDetails(from, { technology: "Postgres" });
    const a = block(keys[0]);
    const b = block(keys[0]);
    store().setSelection([from]);
    expect(store().copyStyle()).toBe(true);
    expect(hasCopiedStyle()).toBe(true);
    store().setSelection([a, b]);
    const undoable = store().past.length;
    expect(store().pasteStyle()).toBe(2);
    for (const id of [a, b]) {
      const data = node(id).data;
      expect(data.kind === "block" && [data.colorKey, data.shape, data.technology, data.label]).toEqual([keys[1], "database", undefined, node(id).data.label]);
    }
    expect(store().past.length).toBe(undoable + 1);
    store().undo();
    expect(node(a).data.colorKey).toBe(keys[0]);
  });

  it("gives a container only what it can show: a component's colour, not its shape", () => {
    const keys = store().diagram.legend.map((entry) => entry.key);
    const from = block(keys[2]);
    store().updateNodeShape(from, "decision");
    store().addContainer({ x: 400, y: 0 });
    const container = store().selectedNodeIds[0];
    store().setSelection([from]);
    store().copyStyle();
    store().setSelection([container]);
    expect(store().pasteStyle()).toBe(1);
    expect(node(container).data.colorKey).toBe(keys[2]);
    expect("shape" in node(container).data).toBe(false);
  });

  it("copies a line's look onto every selected line, and a default look clears what was set", () => {
    const a = block();
    const b = block();
    const c = block();
    const styled = store().addConnection({ source: a, target: b })!;
    store().updateConnection(styled, { color: "#dc2626", weight: "heavy", arrowhead: "open", style: "dashed", label: "keeps its words" });
    const plain = store().addConnection({ source: b, target: c })!;
    store().updateConnection(plain, { label: "mine" });
    store().setSelection([]);
    store().setSelectedEdge(styled);
    expect(store().copyStyle()).toBe(true);
    store().setSelectedEdge(plain);
    expect(store().pasteStyle()).toBe(1);
    expect(edge(plain)).toMatchObject({ color: "#dc2626", weight: "heavy", arrowhead: "open", style: "dashed", label: "mine" });

    // Back the other way: the plain look takes the styling off.
    store().setSelectedEdge(styled);
    store().updateConnection(styled, { color: undefined, weight: undefined, arrowhead: undefined, style: undefined });
    store().copyStyle();
    store().setSelectedEdge(plain);
    store().pasteStyle();
    expect(edge(plain).color).toBeUndefined();
    expect(edge(plain).weight).toBeUndefined();
  });

  it("needs one box or a line to copy from, and changes nothing that can't take the style", () => {
    const a = block();
    const b = block();
    store().setSelection([a, b]);
    expect(store().copyStyle()).toBe(false);
    store().addText({ x: 0, y: 200 });
    const text = store().selectedNodeIds[0];
    store().updateTextStyle(text, { fontSize: 24, bold: true });
    store().copyStyle();
    // A component can't take a text box's font.
    store().setSelection([a]);
    expect(store().pasteStyle()).toBe(0);
  });
});
