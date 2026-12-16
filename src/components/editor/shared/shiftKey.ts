import { useEffect } from "react";
import { create } from "zustand";

/**
 * Whether Shift is held, for the boxes' resize handles: Shift+resize keeps a box's proportions, as in Visio. Read
 * from key and pointer events, so it's right even when Shift was pressed outside the window.
 */
export const useShiftHeld = create<{ held: boolean }>()(() => ({ held: false }));

/** Keeps `useShiftHeld` up to date while the canvas is on screen. */
export function useTrackShift() {
  useEffect(() => {
    const update = (event: KeyboardEvent | PointerEvent) => {
      if (useShiftHeld.getState().held !== event.shiftKey) useShiftHeld.setState({ held: event.shiftKey });
    };
    const release = () => useShiftHeld.setState({ held: false });
    window.addEventListener("keydown", update);
    window.addEventListener("keyup", update);
    window.addEventListener("pointerdown", update);
    window.addEventListener("pointermove", update);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", update);
      window.removeEventListener("keyup", update);
      window.removeEventListener("pointerdown", update);
      window.removeEventListener("pointermove", update);
      window.removeEventListener("blur", release);
    };
  }, []);
}
