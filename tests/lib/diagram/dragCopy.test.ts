import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBlankDiagram, tidyName } from "@/lib/diagram/factory";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { historyKey } from "@/lib/diagram/layout/flowAdapter";
import { syncLinkedParticipants, participantFor } from "@/lib/diagram/sequence/sequence";

const store = () => useDiagramStore.getState();
const view = () => getActiveSection(store().diagram);

beforeEach(() => {
  vi.stubGlobal("window", {});
  store().loadDiagram(createBlankDiagram());
});

/** What the canvas does during a drag: moves the boxes under the drag's undo key. */
function drag(ids: string[], by: { x: number; y: number }) {
  const key = historyKey("move", ids);
  const nodes = view().nodes.map((node) => (ids.includes(node.id) ? { ...node, position: { x: node.position.x + by.x, y: node.position.y + by.y } } : node));
  store().setActiveSectionNodes(nodes, { coalesceKey: key });
  return key;
}

describe("Ctrl/⌘+drag copies (as in Visio)", () => {
  it("leaves the boxes where they were and puts copies, with the line between them, where they were dropped", () => {
    store().addBlock({ x: 0, y: 0 });
    const a = store().selectedNodeIds[0];
    store().addBlock({ x: 300, y: 0 });
    const b = store().selectedNodeIds[0];
    store().addConnection({ source: a, target: b });
    const before = view().nodes;
    const undoable = store().past.length;
    const key = drag([a, b], { x: 0, y: 400 });
    store().dragCopy(before, [a, b], { coalesceKey: key });

    expect(view().nodes).toHaveLength(4);
    expect(view().nodes.find((node) => node.id === a)!.position).toEqual({ x: 0, y: 0 });
    const copies = store().selectedNodeIds.map((id) => view().nodes.find((node) => node.id === id)!);
    expect(copies.map((node) => node.position)).toEqual([
      { x: 0, y: 400 },
      { x: 300, y: 400 },
    ]);
    expect(view().edges).toHaveLength(2);
    // The drag and the copy are one undo step, and the clipboard wasn't used.
    expect(store().past.length).toBe(undoable + 1);
    store().undo();
    expect(view().nodes).toHaveLength(2);
    expect(view().nodes.find((node) => node.id === a)!.position).toEqual({ x: 0, y: 0 });
  });

  it("copies a container with what's inside it, and drops a copied component into the container it lands on", () => {
    store().addContainer({ x: 0, y: 0 });
    const container = store().selectedNodeIds[0];
    store().addBlock({ x: 20, y: 60 }, container);
    store().addContainer({ x: 600, y: 0 });
    const other = store().selectedNodeIds[0];

    let before = view().nodes;
    let key = drag([container], { x: 0, y: 500 });
    store().dragCopy(before, [container], { coalesceKey: key });
    const containerCopy = store().selectedNodeIds[0];
    expect(view().nodes.filter((node) => node.parentId === containerCopy)).toHaveLength(1);

    store().addBlock({ x: 300, y: 300 });
    const loose = store().selectedNodeIds[0];
    before = view().nodes;
    const target = view().nodes.find((node) => node.id === other)!;
    key = drag([loose], { x: target.position.x + 40 - 300, y: target.position.y + 70 - 300 });
    store().dragCopy(before, [loose], { coalesceKey: key });
    const copy = view().nodes.find((node) => node.id === store().selectedNodeIds[0])!;
    expect(copy.parentId).toBe(other);
    expect(view().nodes.find((node) => node.id === loose)!.parentId).toBeUndefined();
  });
});

describe("names on several lines", () => {
  it("are tidied: no blank lines or spaces at the ends of lines", () => {
    expect(tidyName("  Orders \n\n  Service  \n")).toBe("Orders\nService");
    expect(tidyName(" \n ")).toBe("");
  });

  it("go on one line for a sequence participant standing for the component", () => {
    store().addBlock({ x: 0, y: 0 });
    const id = store().selectedNodeIds[0];
    store().updateNodeLabel(id, "Orders\nService");
    const component = view().nodes[0];
    const sectionId = view().id;
    expect(participantFor(sectionId, component).label).toBe("Orders Service");
    const diagram = {
      sections: [
        ...store().diagram.sections,
        { id: "seq", name: "Flow", kind: "sequence" as const, nodes: [], sequence: { participants: [{ ...participantFor(sectionId, component), label: "old" }], steps: [] } },
      ],
    };
    expect(syncLinkedParticipants(diagram).sections[1].sequence!.participants[0].label).toBe("Orders Service");
  });
});
