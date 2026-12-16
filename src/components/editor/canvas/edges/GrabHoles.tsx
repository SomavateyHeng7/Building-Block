"use client";

import { useStore } from "@xyflow/react";
import type { FlowNode } from "@/lib/diagram/layout/flowAdapter";
import { holesPath } from "./componentBoxes";

/** The id of the clip path lines' grab strips use, so they have a hole wherever a component is. */
export const GRAB_HOLES_ID = "bb-grab-holes";

/**
 * One clip path for every line on the canvas: a line passing over a box (drawn above it when it joins boxes in
 * containers) mustn't take a press meant for the box. Shared, so it's worked out once per change, not once per line.
 */
export default function GrabHoles() {
  const d = useStore((state) => holesPath(state.nodes as FlowNode[]));
  return (
    <svg aria-hidden width={0} height={0} style={{ position: "absolute" }}>
      <defs>
        <clipPath id={GRAB_HOLES_ID}>
          <path d={d} clipRule="evenodd" />
        </clipPath>
      </defs>
    </svg>
  );
}
