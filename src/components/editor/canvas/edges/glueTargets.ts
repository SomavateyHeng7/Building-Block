import type { InternalNode } from "@xyflow/react";
import { facingSides } from "@/lib/diagram/layout/layout";
import { pointOnSide, type Glue, type GlueBox } from "@/lib/diagram/layout/glue";
import type { ConnectionSide, Position } from "@/lib/diagram/types";

/**
 * What a line's end can glue to: every component and container on the canvas, where React Flow has them now (so a
 * box being dragged counts where it is), but not text boxes and not `skip` (the line's other end).
 */
export function glueBoxes(nodeLookup: ReadonlyMap<string, InternalNode>, skip: readonly string[] = []): GlueBox[] {
  const boxes: GlueBox[] = [];
  for (const [id, node] of nodeLookup) {
    if (node.type === "text" || node.hidden || skip.includes(id)) continue;
    const width = node.measured?.width ?? node.width ?? 0;
    const height = node.measured?.height ?? node.height ?? 0;
    boxes.push({ id, x: node.internals.positionAbsolute.x, y: node.internals.positionAbsolute.y, width, height });
  }
  return boxes;
}

export interface GluedLine {
  /** Where the dragged end goes, and on which side. */
  free: { at: Position; side: ConnectionSide | null };
  /** Shape glue moves the other end too, onto the side facing the box (as dropping does); else absent. */
  fixed?: { at: Position; side: ConnectionSide };
  /** The box caught, to outline it. */
  box: GlueBox;
}

/**
 * The line as it will be once let go: for shape glue both ends on the sides facing each other (as
 * `suggestConnectionSides` puts them when it's dropped), otherwise the end on the point caught.
 */
export function gluedLine(glue: Glue, boxes: readonly GlueBox[], fixedBox: GlueBox | undefined, end: "source" | "target"): GluedLine | null {
  const box = boxes.find((candidate) => candidate.id === glue.nodeId);
  if (!box) return null;
  if (glue.side || !fixedBox) return { free: { at: glue.at, side: glue.side }, box };
  const sides = end === "target" ? facingSides(fixedBox, box) : facingSides(box, fixedBox);
  const freeSide = end === "target" ? sides.targetSide : sides.sourceSide;
  const fixedSide = end === "target" ? sides.sourceSide : sides.targetSide;
  return { free: { at: pointOnSide(box, freeSide), side: freeSide }, fixed: { at: pointOnSide(fixedBox, fixedSide), side: fixedSide }, box };
}
