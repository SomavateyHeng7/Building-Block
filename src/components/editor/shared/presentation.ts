import { create } from "zustand";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";

/**
 * Presentation mode, as Visio's (F5): the diagram alone, full screen and read-only, a tab at a time, for walking a
 * review meeting through it. Screen state, not part of the diagram: entering, leaving and moving between tabs change
 * nothing in the file.
 */
export const usePresentation = create<{ presenting: boolean }>()(() => ({ presenting: false }));

export function startPresenting() {
  if (usePresentation.getState().presenting) return;
  const store = useDiagramStore.getState();
  // The tab itself rather than an internal design, and nothing highlighted (in that order: closing a design selects
  // the component it belongs to).
  if (getActiveSection(store.diagram).parent) store.closeDetail();
  store.setSelection([]);
  store.setSelectedEdge(null);
  usePresentation.setState({ presenting: true });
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
  if (index !== at) store.setActiveSection(sections[index].id);
}
