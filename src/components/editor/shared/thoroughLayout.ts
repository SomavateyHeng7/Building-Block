import { create } from "zustand";
import { isSequenceSection } from "@/lib/diagram/factory";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import type { TidyDirection } from "@/lib/diagram/layout/autoLayout";
import { toast } from "@/lib/editor/toast";
import { reportIfStaleApp } from "@/lib/editor/staleApp";
import { focusNodes } from "../canvas/canvasFocus";

/** Whether a thorough layout is being worked out, so its buttons can say so and not start a second. */
export const useThoroughLayout = create<{ busy: boolean }>()(() => ({ busy: false }));

/**
 * Lays the tab (or internal design) on screen out with ELK (`elkLayout`): every box at once, across containers, with
 * as few crossings as it can find. One undo step, like Tidy. If the view changes while ELK works, nothing is moved.
 * `fit` is called once it's in place, to bring it all into view.
 */
export async function layOutThoroughly(direction: TidyDirection, fit?: () => void): Promise<void> {
  if (useThoroughLayout.getState().busy) return;
  const view = getActiveSection(useDiagramStore.getState().diagram);
  if (isSequenceSection(view) || !view.nodes.length) return;
  useThoroughLayout.setState({ busy: true });
  try {
    const { elkLayout } = await import("@/lib/diagram/layout/elkLayout");
    const laid = await elkLayout(view.nodes, view.edges ?? [], { direction });
    if (!useDiagramStore.getState().applyLayout(laid, view.nodes)) {
      toast.info("The diagram changed while it was being laid out", { description: "Nothing was moved. Try again." });
      return;
    }
    // Into view as a whole: what moved may be anywhere now.
    if (fit) fit();
    else focusNodes(getActiveSection(useDiagramStore.getState().diagram).nodes.map((node) => node.id));
  } catch (error) {
    if (reportIfStaleApp(error)) return;
    toast.error("Couldn't lay the diagram out", { description: "Try Tidy instead: it's simpler, and works the same way." });
  } finally {
    useThoroughLayout.setState({ busy: false });
  }
}
