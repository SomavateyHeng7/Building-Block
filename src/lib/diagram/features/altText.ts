import type { DiagramEdge, DiagramNode, DiagramSection } from "../types";
import { connectionCaption } from "../layout/flowAdapter";

/**
 * Alt text written from the diagram itself, as a starting point to edit: what a tab shows, or what one shape is and
 * what it talks to. Plain sentences a screen reader reads well, kept short.
 */

const MAX_LISTED = 8;
const MAX_FLOWS = 12;

function list(names: string[]): string {
  const shown = names.slice(0, MAX_LISTED);
  const more = names.length - shown.length;
  const text = shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : (shown[0] ?? "");
  return more > 0 ? `${shown.join(", ")} and ${more} more` : text;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

function flowSentence(edge: DiagramEdge, name: (id: string) => string): string {
  const caption = connectionCaption({ label: edge.label });
  const how = edge.protocol ? ` over ${edge.protocol}` : "";
  if (edge.direction === "both") return `${name(edge.source)} and ${name(edge.target)} exchange ${caption || "data"}${how}`;
  if (edge.direction === "none") return `${name(edge.source)} is linked to ${name(edge.target)}${caption ? ` (${caption})` : ""}${how}`;
  return `${name(edge.source)} ${caption ? `sends ${caption} to` : "connects to"} ${name(edge.target)}${how}`;
}

/** "Current: 2 containers and 6 components. Back office holds Orders and Billing. Web sends Orders to API over REST…" */
export function suggestTabAlt(view: Pick<DiagramSection, "name" | "nodes" | "edges">): string {
  const names = new Map(view.nodes.map((node) => [node.id, oneLine(node.data.label) || "Untitled"]));
  const name = (id: string) => names.get(id) ?? "?";
  const containers = view.nodes.filter((node) => node.type === "container");
  const components = view.nodes.filter((node) => node.type === "block");
  const sentences: string[] = [];
  const counts = [containers.length ? plural(containers.length, "container") : "", plural(components.length, "component")].filter(Boolean);
  sentences.push(`${oneLine(view.name)}: an architecture diagram with ${counts.join(" and ")}`);
  for (const container of containers.slice(0, MAX_LISTED)) {
    const inside = view.nodes.filter((node) => node.parentId === container.id && node.type !== "text").map((node) => name(node.id));
    if (inside.length) sentences.push(`${name(container.id)} holds ${list(inside)}`);
  }
  const loose = components.filter((node) => !node.parentId).map((node) => name(node.id));
  if (loose.length && containers.length) sentences.push(`Outside any container: ${list(loose)}`);
  else if (loose.length) sentences.push(`Components: ${list(loose)}`);
  const edges = view.edges ?? [];
  for (const edge of edges.slice(0, MAX_FLOWS)) sentences.push(flowSentence(edge, name));
  if (edges.length > MAX_FLOWS) sentences.push(`And ${plural(edges.length - MAX_FLOWS, "more connection")}`);
  return `${sentences.join(". ")}.`;
}

/** "Orders (Java / Spring), in Back office. Receives Checkout from Web over REST. Sends Invoices to Billing." */
export function suggestNodeAlt(node: DiagramNode, nodes: readonly DiagramNode[], edges: readonly DiagramEdge[]): string {
  const names = new Map(nodes.map((candidate) => [candidate.id, oneLine(candidate.data.label) || "Untitled"]));
  const name = (id: string) => names.get(id) ?? "?";
  const parent = node.parentId ? names.get(node.parentId) : undefined;
  const sentences = [`${name(node.id)}${node.data.technology ? ` (${node.data.technology})` : ""}${parent ? `, in ${parent}` : ""}`];
  if (node.type === "container") {
    const inside = nodes.filter((candidate) => candidate.parentId === node.id && candidate.type !== "text").map((candidate) => name(candidate.id));
    sentences[0] += inside.length ? `, holding ${list(inside)}` : ", empty";
  }
  if (node.data.description) sentences.push(oneLine(node.data.description));
  const own = edges.filter((edge) => edge.source === node.id || edge.target === node.id).slice(0, MAX_FLOWS);
  for (const edge of own) sentences.push(flowSentence(edge, name));
  return `${sentences.join(". ")}.`;
}
