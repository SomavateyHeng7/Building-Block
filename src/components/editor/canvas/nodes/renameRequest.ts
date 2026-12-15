import { useEffect } from "react";
import { create } from "zustand";

/**
 * Asks a box on the canvas to open its name (or a text box's text) for typing, as double-clicking it does: from the
 * right-click menu's Rename, or F2 (Visio's "Edit text"). Screen state, not part of the diagram.
 */
const useRenameRequest = create<{ id: string | null }>()(() => ({ id: null }));

export function requestRename(id: string) {
  useRenameRequest.setState({ id });
}

/** Calls `start` when box `id` is asked to be renamed. */
export function useRenameRequested(id: string, start: () => void) {
  const requested = useRenameRequest((state) => state.id === id);
  useEffect(() => {
    if (!requested) return;
    useRenameRequest.setState({ id: null });
    start();
  }, [requested, start]);
}
