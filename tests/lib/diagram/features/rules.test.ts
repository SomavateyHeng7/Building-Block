import { describe, expect, it } from "vitest";
import { checkRules, describeRule, newRule, ruleReady } from "@/lib/diagram/features/rules";
import { diagramHints } from "@/lib/diagram/features/hints";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { useDiagramStore } from "@/lib/diagram/store";
import { parseDiagram } from "@/lib/diagram/validate";
import type { ArchitectureRule, DiagramEdge, DiagramNode } from "@/lib/diagram/types";

const container = (id: string, label: string, parentId?: string): DiagramNode => ({
  id,
  type: "container",
  position: { x: 0, y: 0 },
  size: { width: 400, height: 300 },
  ...(parentId ? { parentId } : {}),
  data: { kind: "container", label },
});
const block = (id: string, label: string, extra: { parentId?: string; layer?: string; data?: Record<string, unknown> } = {}): DiagramNode =>
  ({
    id,
    type: "block",
    position: { x: 0, y: 0 },
    size: { width: 100, height: 50 },
    ...(extra.parentId ? { parentId: extra.parentId } : {}),
    ...(extra.layer ? { layer: extra.layer } : {}),
    data: { kind: "block", label, containerId: null, ...extra.data },
  }) as DiagramNode;
const edge = (id: string, source: string, target: string, extra: Partial<DiagramEdge> = {}): DiagramEdge => ({ id, source, target, ...extra });

const nodes = [
  container("web", "Web Tier"),
  container("data", "Data Tier"),
  container("inner", "Replicas", "data"),
  block("site", "Website", { parentId: "web", data: { technology: "React", owner: "Front end", colorKey: "app" } }),
  block("api", "API", { data: { technology: "Java", fields: { Cost: "40" } }, layer: "layer_core" }),
  block("db", "Orders DB", { parentId: "data", data: { technology: "PostgreSQL" } }),
  block("replica", "Replica", { parentId: "inner", data: { technology: "postgresql 16" } }),
];
const edges = [
  edge("e1", "site", "db", { protocol: "SQL" }),
  edge("e2", "site", "api", { protocol: "HTTPS" }),
  edge("e3", "api", "db", { protocol: "JDBC" }),
  edge("e4", "replica", "site", { protocol: "HTTP", direction: "both" }),
];

describe("architecture rules", () => {
  it("flags connections that mustn't exist, either way for a two-way line, at any depth of container", () => {
    const rule: ArchitectureRule = { id: "r", kind: "forbid-connection", from: { by: "container", value: "web tier" }, to: { by: "container", value: "Data Tier" } };
    expect(checkRules(nodes, edges, [rule]).map((found) => found.id)).toEqual(["e1", "e4"]);
    const byTech: ArchitectureRule = { id: "r", kind: "forbid-connection", from: { by: "any" }, to: { by: "technology", value: "mysql, PostgreSQL" } };
    expect(checkRules(nodes, edges, [byTech]).map((found) => found.id)).toEqual(["e1", "e3", "e4"]);
  });

  it("asks for details and fields, and for allowed protocols and at most N connections", () => {
    const owner: ArchitectureRule = { id: "o", kind: "require-detail", match: { by: "any" }, detail: "owner" };
    expect(checkRules(nodes, edges, [owner]).map((found) => found.id)).toEqual(["api", "db", "replica"]);
    const cost: ArchitectureRule = { id: "c", kind: "require-detail", match: { by: "layer", value: "layer_core" }, detail: "field:Cost" };
    expect(checkRules(nodes, edges, [cost])).toEqual([]);
    const protocols: ArchitectureRule = { id: "p", kind: "allowed-protocols", match: { by: "category", value: "app" }, protocols: ["https", "SQL"] };
    expect(checkRules(nodes, edges, [protocols]).map((found) => [found.id, found.message])).toEqual([["e4", "Uses HTTP."]]);
    const busy: ArchitectureRule = { id: "m", kind: "max-connections", match: { by: "any" }, max: 2 };
    expect(checkRules(nodes, edges, [busy]).map((found) => [found.id, found.message])).toEqual([["site", "3 connections."]]);
  });

  it("skips a rule that isn't filled in, and says each rule in words", () => {
    const blank = newRule("forbid-connection");
    expect(ruleReady(blank)).toBe(false);
    expect(checkRules(nodes, edges, [blank])).toEqual([]);
    const legend = [{ key: "app", label: "Apps", color: "#ffffff" }];
    const rule: ArchitectureRule = { id: "r", kind: "forbid-connection", from: { by: "category", value: "app" }, to: { by: "container", value: "Data Tier" } };
    expect(describeRule(rule, { legend })).toBe("Apps components don't connect to components in Data Tier");
    expect(describeRule({ ...rule, name: "  No direct DB access " }, { legend })).toBe("No direct DB access");
    expect(describeRule({ id: "o", kind: "require-detail", match: { by: "container", value: "Web" }, detail: "owner" }, { legend })).toBe("Components in Web have an owner");
    expect(describeRule({ id: "x", kind: "max-connections", match: { by: "any" }, max: 1 }, { legend })).toBe("Every component has at most 1 connection");
  });

  it("are listed by Check on tabs and internal designs", () => {
    const diagram = createBlankDiagram();
    const api = block("api2", "API", { data: { detail: { nodes: [block("x", "Handler"), block("y", "Store")], edges: [edge("in", "x", "y", { protocol: "FTP" })] } } });
    diagram.sections[0] = { ...diagram.sections[0], nodes: [...nodes, api], edges };
    diagram.rules = [{ id: "p", kind: "allowed-protocols", match: { by: "any" }, protocols: ["HTTPS", "SQL", "JDBC"] }];
    const hints = diagramHints(diagram).filter((hint) => hint.kind === "rule");
    expect(hints.map((hint) => [hint.id, hint.detailId, hint.label])).toEqual([
      ["e4", undefined, "Replica → Website"],
      ["in", "api2", "Handler → Store"],
    ]);
  });

  it("are kept in the file, with bad ones left out and a note", () => {
    const diagram = createBlankDiagram();
    const raw = {
      ...diagram,
      rules: [
        { id: "a", kind: "forbid-connection", from: { by: "container", value: "Web" }, to: { by: "any", value: "ignored" } },
        { id: "b", kind: "require-detail", match: { by: "any" }, detail: "field:  Cost " },
        { id: "c", kind: "max-connections", match: { by: "technology", value: "Kafka" }, max: 5000.4 },
        { id: "d", kind: "allowed-protocols", match: { by: "any" }, protocols: ["HTTPS", "", 3] },
        { id: "a", kind: "require-detail", match: { by: "any" }, detail: "owner" },
        { id: "e", kind: "teleport", match: { by: "any" } },
        { id: "f", kind: "require-detail", match: { by: "nowhere" }, detail: "owner" },
      ],
    };
    const { diagram: read, fixes } = parseDiagram(raw);
    expect(read.rules).toEqual([
      { id: "a", kind: "forbid-connection", from: { by: "container", value: "Web" }, to: { by: "any" } },
      { id: "b", kind: "require-detail", match: { by: "any" }, detail: "field:Cost" },
      { id: "c", kind: "max-connections", match: { by: "technology", value: "Kafka" }, max: 999 },
      { id: "d", kind: "allowed-protocols", match: { by: "any" }, protocols: ["HTTPS", "3"] },
    ]);
    expect(fixes.some((fix) => fix.includes("3 rules"))).toBe(true);
  });

  it("are added, changed (one undo step per rule) and removed in the store, and follow a renamed field", () => {
    const diagram = createBlankDiagram();
    diagram.fields = ["Cost"];
    useDiagramStore.getState().loadDiagram(diagram);
    const store = useDiagramStore.getState();
    const rule = newRule("require-detail") as Extract<ArchitectureRule, { kind: "require-detail" }>;
    expect(store.addRule(rule)).toBe(true);
    store.updateRule({ ...rule, detail: "field:Cost" });
    store.updateRule({ ...rule, detail: "field:Cost", name: "Costed" });
    store.renameField("Cost", "Monthly cost");
    expect(useDiagramStore.getState().diagram.rules?.[0]).toMatchObject({ detail: "field:Monthly cost", name: "Costed" });
    useDiagramStore.getState().undo();
    useDiagramStore.getState().undo();
    expect(useDiagramStore.getState().diagram.rules?.[0]).toEqual(rule);
    useDiagramStore.getState().removeRule(rule.id);
    expect(useDiagramStore.getState().diagram.rules).toBeUndefined();
  });
});
