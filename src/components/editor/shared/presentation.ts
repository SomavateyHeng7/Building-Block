import { create } from "zustand";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { isSequenceSection } from "@/lib/diagram/factory";
import { hiddenIds } from "@/lib/diagram/features/layers";
import { numberInFlowOrder } from "@/lib/diagram/layout/flowOrder";
import type { Diagram, DiagramEdge } from "@/lib/diagram/types";

/**
 * Presentation mode, as Visio's (F5): the diagram alone, full screen and read-only, a tab at a time, for walking a
 * review meeting through it. Screen state, not part of the diagram: entering, leaving and moving between tabs change
 * nothing in the file.
 */
export const usePresentation = create<{
  presenting: boolean;
  /** Flow by flow: each tab starts as a whole, then each → shows the next connection in the flow's order. */
  flow: boolean;
  /** The connection shown (1, 2, 3…), or 0 for the whole tab. */
  step: number;
}>()(() => ({ presenting: false, flow: false, step: 0 }));

/**
 * The open tab's connections in the order a flow-by-flow presentation shows them: by their step numbers where the
 * diagram has them (`numberConnectionsInFlowOrder`, or typed), else in the order the flow reaches them. Connections
 * on a hidden layer are left out.
 */
export function flowSteps(diagram: Diagram): DiagramEdge[] {
  const section = getActiveSection(diagram);
  if (isSequenceSection(section) || !section.edges?.length) return [];
  const hidden = hiddenIds(section.nodes, diagram.layers);
  const shown = section.edges.filter((edge) => !hidden.has(edge.source) && !hidden.has(edge.target));
  const numbered = shown.every((edge) => typeof edge.step === "number") ? shown : numberInFlowOrder(section.nodes, shown);
  return [...numbered].sort((a, b) => (a.step ?? 0) - (b.step ?? 0));
}

export function setPresentingFlow(flow: boolean) {
  usePresentation.setState({ flow, step: 0 });
}

/**
 * Forward or back one: the next connection when presenting flow by flow, else (or after the last one) the next tab.
 * Coming back into a tab shows its flow complete, as it was left.
 */
export function presentStep(by: 1 | -1) {
  const { flow, step } = usePresentation.getState();
  const total = flow ? flowSteps(useDiagramStore.getState().diagram).length : 0;
  if (by === 1 && step < total) return usePresentation.setState({ step: step + 1 });
  if (by === -1 && step > 0) return usePresentation.setState({ step: step - 1 });
  const before = useDiagramStore.getState().diagram.activeSectionId;
  presentTab(by);
  if (useDiagramStore.getState().diagram.activeSectionId === before) return;
  usePresentation.setState({ step: by === -1 && flow ? flowSteps(useDiagramStore.getState().diagram).length : 0 });
}

export function startPresenting() {
  if (usePresentation.getState().presenting) return;
  const store = useDiagramStore.getState();
  // The tab itself rather than an internal design, and nothing highlighted (in that order: closing a design selects
  // the component it belongs to).
  if (getActiveSection(store.diagram).parent) store.closeDetail();
  store.setSelection([]);
  store.setSelectedEdge(null);
  usePresentation.setState({ presenting: true, step: 0 });
  // Full screen where the browser allows it (it needs the click or key press that started this); without it the
  // presentation still fills the window.
  void document.documentElement.requestFullscreen?.().catch(() => {});
}

export function stopPresenting() {
  if (!usePresentation.getState().presenting) return;
  usePresentation.setState({ presenting: false });
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}

/** Moves to the tab `step` away (or the first or last), staying in bounds. */
export function presentTab(to: number | "first" | "last") {
  const store = useDiagramStore.getState();
  const { sections, activeSectionId } = store.diagram;
  const at = sections.findIndex((section) => section.id === activeSectionId);
  const index = to === "first" ? 0 : to === "last" ? sections.length - 1 : Math.max(0, Math.min(sections.length - 1, at + to));
  if (index !== at) {
    store.setActiveSection(sections[index].id);
    usePresentation.setState({ step: 0 });
  }
}
