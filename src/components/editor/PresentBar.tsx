"use client";

import { useMemo } from "react";
import { useDiagramStore } from "@/lib/diagram/store";
import { flowSteps, presentStep, setPresentingFlow, stopPresenting, usePresentation } from "./shared/presentation";

const BUTTON =
  "inline-flex h-9 min-w-9 items-center justify-center rounded-md px-2 text-sm font-medium text-zinc-100 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-30 disabled:hover:bg-transparent";

/**
 * The small bar at the bottom of a presentation: the tab on screen, back and next, and how to leave. Faint until
 * pointed at, so it doesn't compete with the diagram.
 */
export default function PresentBar() {
  const sections = useDiagramStore((state) => state.diagram.sections);
  const activeId = useDiagramStore((state) => state.diagram.activeSectionId);
  const at = sections.findIndex((section) => section.id === activeId);
  const diagram = useDiagramStore((state) => state.diagram);
  const flow = usePresentation((state) => state.flow);
  const step = usePresentation((state) => state.step);
  const steps = useMemo(() => (flow ? flowSteps(diagram) : []), [flow, diagram]);
  const current = step ? steps[step - 1] : undefined;
  const names = useMemo(() => {
    const section = sections[at];
    return new Map((section?.nodes ?? []).map((node) => [node.id, node.data.label || "Untitled"]));
  }, [sections, at]);
  // "Web sends Orders to API over REST", for the step on show.
  const said = current
    ? `${names.get(current.source)} → ${names.get(current.target)}${current.label ? `: ${current.label}` : ""}${current.protocol ? ` (${current.protocol})` : ""}`
    : "";
  const atStart = at <= 0 && step === 0;
  const atEnd = at >= sections.length - 1 && step >= steps.length;

  return (
    <div
      role="toolbar"
      aria-label="Presentation"
      className="pointer-events-auto absolute bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-transparent bg-zinc-900/85 px-2 py-1.5 opacity-40 shadow-lg dark:border-white/20 dark:bg-zinc-700/90 dark:opacity-70 dark:focus-within:opacity-100 dark:hover:opacity-100 backdrop-blur transition-opacity focus-within:opacity-100 hover:opacity-100 pb-safe"
    >
      <button type="button" className={BUTTON} disabled={atStart} onClick={() => presentStep(-1)} aria-label={flow ? "Back" : "Previous tab"} title={flow ? "Back (←)" : "Previous tab (←)"}>
        ‹
      </button>
      <span className="min-w-32 max-w-72 truncate px-2 text-center text-sm text-zinc-100" aria-live="polite">
        {sections[at]?.name}
        {sections.length > 1 && <span className="ml-2 text-xs text-zinc-400 tabular-nums">{at + 1} / {sections.length}</span>}
        {flow && steps.length > 0 && (
          <span className="block truncate text-xs text-zinc-300">
            {step ? `Step ${step} of ${steps.length}: ${said}` : `${steps.length} step${steps.length === 1 ? "" : "s"}: → to start`}
          </span>
        )}
      </span>
      <button
        type="button"
        className={BUTTON}
        disabled={atEnd}
        onClick={() => presentStep(1)}
        aria-label={flow ? "Next" : "Next tab"}
        title={flow ? "Next step, then the next tab (→ or Space)" : "Next tab (→ or Space)"}
      >
        ›
      </button>
      <span aria-hidden className="mx-1 h-5 w-px bg-white/20" />
      <button
        type="button"
        className={`${BUTTON} ${flow ? "bg-white/20" : ""}`}
        aria-pressed={flow}
        onClick={() => setPresentingFlow(!flow)}
        title="Flow by flow: show the connections one at a time, in the flow's order (F)"
      >
        Flow by flow
      </button>
      <button type="button" className={BUTTON} onClick={stopPresenting} title="Stop presenting (Esc)">
        Exit
      </button>
    </div>
  );
}
