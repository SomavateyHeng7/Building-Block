import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { countMatches, replaceInDiagram, replacePattern } from "@/lib/diagram/features/replace";
import { addParticipant, addStep, newMessage, newNote, newParticipant } from "@/lib/diagram/sequence/sequence";

const store = () => useDiagramStore.getState();
const view = () => getActiveSection(store().diagram);

beforeEach(() => {
  vi.stubGlobal("window", {});
  store().loadDiagram(createBlankDiagram());
});

function twoConnected() {
  store().addBlock({ x: 0, y: 0 });
  const a = store().selectedNodeIds[0];
  store().updateNodeLabel(a, "Orders API");
  store().updateNodeDetails(a, { technology: "Java", owner: "Team API", notes: "The API for orders" });
  store().addBlock({ x: 300, y: 0 });
  const b = store().selectedNodeIds[0];
  store().updateNodeLabel(b, "APIs gateway");
  const edge = store().addConnection({ source: a, target: b })!;
  store().updateConnection(edge, { label: "Calls the API", protocol: "api/HTTPS" });
  return { a, b, edge };
}

describe("find and replace", () => {
  it("replaces in names, details and connections, ignoring case by default, as one undo step", () => {
    const { a, b, edge } = twoConnected();
    const undoable = store().past.length;
    expect(store().replaceText("api", "Service")).toBe(6);
    const nodeA = view().nodes.find((node) => node.id === a)!.data;
    expect(nodeA.label).toBe("Orders Service");
    expect(nodeA.kind === "block" && [nodeA.owner, nodeA.notes]).toEqual(["Team Service", "The Service for orders"]);
    expect(view().nodes.find((node) => node.id === b)!.data.label).toBe("Services gateway");
    const line = view().edges!.find((candidate) => candidate.id === edge)!;
    expect([line.label, line.protocol]).toEqual(["Calls the Service", "Service/HTTPS"]);
    expect(store().past.length).toBe(undoable + 1);
    store().undo();
    expect(view().nodes.find((node) => node.id === a)!.data.label).toBe("Orders API");
  });

  it("matches case and whole words when asked", () => {
    twoConnected();
    const { diagram } = store();
    expect(countMatches(diagram, "api", { matchCase: true })).toBe(1); // "api/HTTPS"
    expect(countMatches(diagram, "API", { wholeWord: true })).toBe(5); // not "APIs"
    expect(countMatches(diagram, "API", { matchCase: true, wholeWord: true })).toBe(4);
  });

  it("takes the find text and the replacement literally", () => {
    store().addBlock({ x: 0, y: 0 });
    store().updateNodeLabel(store().selectedNodeIds[0], "Cost (USD) $1.5");
    expect(replacePattern("(USD)")!.test("Cost (USD)")).toBe(true);
    store().replaceText("$1.5", "$&2");
    expect(view().nodes[0].data.label).toBe("Cost (USD) $&2");
  });

  it("reaches internal designs, sequence tabs, and can keep to one tab", () => {
    store().addBlock({ x: 0, y: 0 });
    const outer = store().selectedNodeIds[0];
    store().updateNodeLabel(outer, "Kafka bridge");
    store().openDetail(outer);
    store().addBlock({ x: 0, y: 0 });
    store().updateNodeLabel(store().selectedNodeIds[0], "Kafka consumer");
    store().closeDetail();
    const firstTab = view().id;
    store().addSection("Flow", "sequence");
    store().updateSequence((sequence) => {
      const p = newParticipant("Kafka");
      const q = newParticipant("Shop");
      let next = addParticipant(addParticipant(sequence, p), q);
      next = addStep(next, newMessage(p.id, q.id, { label: "Kafka event", protocol: "Kafka" }));
      return addStep(next, newNote([p.id], "Kafka retries"));
    });
    const { diagram } = store();
    expect(countMatches(diagram, "Kafka")).toBe(6);
    expect(countMatches(diagram, "Kafka", { sectionId: firstTab })).toBe(2);
    const { diagram: replaced, count } = replaceInDiagram(diagram, "Kafka", "Pulsar", { sectionId: firstTab });
    expect(count).toBe(2);
    expect(JSON.stringify(replaced.sections[0])).not.toContain("Kafka");
    expect(replaced.sections[1]).toBe(diagram.sections[1]);
  });

  it("changes nothing, and adds no undo step, when nothing matches", () => {
    twoConnected();
    const before = store().diagram;
    const undoable = store().past.length;
    expect(store().replaceText("nowhere", "x")).toBe(0);
    expect(store().diagram).toBe(before);
    expect(store().past.length).toBe(undoable);
    expect(store().replaceText("", "x")).toBe(0);
  });

  it("leaves comments, ids and links alone", () => {
    store().addBlock({ x: 0, y: 0 });
    const id = store().selectedNodeIds[0];
    store().updateNodeDetails(id, { link: "https://example.com/api" });
    expect(countMatches(store().diagram, "api")).toBe(0);
    expect(countMatches(store().diagram, id)).toBe(0);
  });
});
