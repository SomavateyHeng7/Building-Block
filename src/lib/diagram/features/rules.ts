import { createId } from "../factory";
import type { ArchitectureRule, Diagram, DiagramEdge, DiagramNode, RuleDetail, RuleMatch } from "../types";

export const MAX_RULES = 50;
export const MAX_RULE_PROTOCOLS = 20;
export const MAX_RULE_CONNECTIONS = 999;

export const RULE_KINDS: { kind: ArchitectureRule["kind"]; label: string; hint: string }[] = [
  { kind: "forbid-connection", label: "Mustn't connect", hint: "Say which components may not talk to which, e.g. the web tier straight to a database." },
  { kind: "require-detail", label: "Must have a detail", hint: "Every component of a kind needs an owner, a technology or one of your fields." },
  { kind: "allowed-protocols", label: "Allowed protocols", hint: "Connections may only use these protocols, e.g. HTTPS, mTLS." },
  { kind: "max-connections", label: "At most N connections", hint: "Flags a component with too many connections, a sign it does too much." },
];

export const MATCH_KINDS: { by: RuleMatch["by"]; label: string }[] = [
  { by: "any", label: "Any component" },
  { by: "category", label: "In the category" },
  { by: "container", label: "In the container" },
  { by: "layer", label: "On the layer" },
  { by: "technology", label: "With technology" },
];

/** A new rule of `kind`, ready to fill in. */
export function newRule(kind: ArchitectureRule["kind"]): ArchitectureRule {
  const id = createId("rule");
  const any: RuleMatch = { by: "any" };
  switch (kind) {
    case "forbid-connection":
      return { id, kind, from: { by: "container", value: "" }, to: { by: "container", value: "" } };
    case "require-detail":
      return { id, kind, match: any, detail: "owner" };
    case "allowed-protocols":
      return { id, kind, match: any, protocols: ["HTTPS"] };
    case "max-connections":
      return { id, kind, match: any, max: 8 };
  }
}

/** The comma-separated words of a technology match, folded. */
function words(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((word) => word.trim().toLowerCase())
    .filter(Boolean);
}

/** Whether a match is filled in enough to check: "In the container" with no name matches nothing. */
export function matchReady(match: RuleMatch): boolean {
  return match.by === "any" || !!match.value?.trim();
}

/** Whether a rule says enough to be checked. */
export function ruleReady(rule: ArchitectureRule): boolean {
  switch (rule.kind) {
    case "forbid-connection":
      return matchReady(rule.from) && matchReady(rule.to);
    case "require-detail":
      return matchReady(rule.match) && (!rule.detail.startsWith("field:") || rule.detail.length > "field:".length);
    case "allowed-protocols":
      return matchReady(rule.match) && rule.protocols.length > 0;
    case "max-connections":
      return matchReady(rule.match) && rule.max >= 0;
  }
}

/** Tells whether a component matches, on one canvas. */
export function matcher(match: RuleMatch, nodes: DiagramNode[]): (node: DiagramNode) => boolean {
  if (!matchReady(match)) return () => false;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const value = (match.value ?? "").trim().toLowerCase();
  switch (match.by) {
    case "any":
      return (node) => node.data.kind === "block";
    case "category":
      return (node) => node.data.kind === "block" && node.data.colorKey === match.value;
    case "layer":
      return (node) => node.data.kind === "block" && node.layer === match.value;
    case "technology": {
      const wanted = words(match.value);
      return (node) =>
        node.data.kind === "block" && wanted.some((word) => (node.data.technology ?? "").toLowerCase().includes(word));
    }
    case "container":
      // In it at any depth: a component in a container inside "Data Tier" is in the Data Tier.
      return (node) => {
        if (node.data.kind !== "block") return false;
        for (let parent = node.parentId ? byId.get(node.parentId) : undefined, depth = 0; parent && depth < 50; depth++) {
          if (parent.data.label.trim().toLowerCase() === value) return true;
          parent = parent.parentId ? byId.get(parent.parentId) : undefined;
        }
        return false;
      };
  }
}

function matchText(match: RuleMatch, diagram: Pick<Diagram, "legend" | "layers">): string {
  const value = match.value?.trim() || "…";
  switch (match.by) {
    case "any":
      return "any component";
    case "category":
      return `${diagram.legend.find((entry) => entry.key === match.value)?.label ?? value} components`;
    case "container":
      return `components in ${value}`;
    case "layer":
      return `components on the ${diagram.layers?.find((layer) => layer.id === match.value)?.name ?? value} layer`;
    case "technology":
      return `${value} components`;
  }
}

export function detailName(detail: RuleDetail): string {
  return detail.startsWith("field:") ? detail.slice("field:".length) : detail === "link" ? "a link" : `a${detail === "owner" ? "n" : ""} ${detail}`;
}

/** The rule in words: its own name if it has one, else "Components in Web don't connect to components in Data". */
export function describeRule(rule: ArchitectureRule, diagram: Pick<Diagram, "legend" | "layers">): string {
  if (rule.name?.trim()) return rule.name.trim();
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  // "Every component has…", but "Components in Web have…".
  const subject = (match: RuleMatch, plural: string, singular: string) =>
    match.by === "any" ? `Every component ${singular}` : `${capital(matchText(match, diagram))} ${plural}`;
  switch (rule.kind) {
    case "forbid-connection":
      return rule.from.by === "any"
        ? `Nothing connects to ${matchText(rule.to, diagram)}`
        : `${capital(matchText(rule.from, diagram))} don't connect to ${matchText(rule.to, diagram)}`;
    case "require-detail":
      return subject(rule.match, `have ${detailName(rule.detail)}`, `has ${detailName(rule.detail)}`);
    case "allowed-protocols":
      return `Connections of ${matchText(rule.match, diagram)} use ${rule.protocols.join(", ") || "…"}`;
    case "max-connections": {
      const most = `at most ${rule.max} connection${rule.max === 1 ? "" : "s"}`;
      return subject(rule.match, `have ${most}`, `has ${most}`);
    }
  }
}

export interface RuleBreak {
  ruleId: string;
  id: string;
  target: "node" | "edge";
  message: string;
}

function hasDetail(node: DiagramNode, detail: RuleDetail): boolean {
  if (detail.startsWith("field:")) return !!node.data.fields?.[detail.slice("field:".length)]?.trim();
  const value = node.data[detail as "owner"];
  return typeof value === "string" && !!value.trim();
}

/** Every place one canvas breaks the rules. */
export function checkRules(nodes: DiagramNode[], edges: DiagramEdge[], rules: ArchitectureRule[]): RuleBreak[] {
  const breaks: RuleBreak[] = [];
  const names = new Map(nodes.map((node) => [node.id, node.data.label || "Untitled"]));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const linked = edges.filter((edge) => byId.has(edge.source) && byId.has(edge.target));
  for (const rule of rules) {
    if (!ruleReady(rule)) continue;
    switch (rule.kind) {
      case "forbid-connection": {
        const from = matcher(rule.from, nodes);
        const to = matcher(rule.to, nodes);
        for (const edge of linked) {
          const source = byId.get(edge.source)!;
          const target = byId.get(edge.target)!;
          // A two-way line goes both ways; a line with no arrows says nothing about which way, so either counts.
          const either = edge.direction === "both" || edge.direction === "none";
          if ((from(source) && to(target)) || (either && from(target) && to(source))) {
            breaks.push({ ruleId: rule.id, id: edge.id, target: "edge", message: `${names.get(edge.source)} → ${names.get(edge.target)}` });
          }
        }
        break;
      }
      case "require-detail": {
        const match = matcher(rule.match, nodes);
        for (const node of nodes) {
          if (match(node) && !hasDetail(node, rule.detail)) {
            breaks.push({ ruleId: rule.id, id: node.id, target: "node", message: `No ${detailName(rule.detail).replace(/^an? /, "")}.` });
          }
        }
        break;
      }
      case "allowed-protocols": {
        const match = matcher(rule.match, nodes);
        const allowed = new Set(rule.protocols.map((protocol) => protocol.trim().toLowerCase()));
        for (const edge of linked) {
          const protocol = edge.protocol?.trim();
          // A connection with no protocol is Check's own "no protocol" hint.
          if (!protocol || allowed.has(protocol.toLowerCase())) continue;
          if (match(byId.get(edge.source)!) || match(byId.get(edge.target)!)) {
            breaks.push({ ruleId: rule.id, id: edge.id, target: "edge", message: `Uses ${protocol}.` });
          }
        }
        break;
      }
      case "max-connections": {
        const match = matcher(rule.match, nodes);
        const count = new Map<string, number>();
        for (const edge of linked) for (const end of [edge.source, edge.target]) count.set(end, (count.get(end) ?? 0) + 1);
        for (const node of nodes) {
          const total = count.get(node.id) ?? 0;
          if (match(node) && total > rule.max) breaks.push({ ruleId: rule.id, id: node.id, target: "node", message: `${total} connections.` });
        }
        break;
      }
    }
  }
  return breaks;
}
