import type { ConnectionSide, Position } from "../types";

/**
 * Where a dragged line end would glue, the way Visio does it. Three kinds, tried in this order:
 *
 * - **point**: the pointer is on a box's connection dot (a side's middle). Only close up, so the end doesn't leap
 *   to a dot from across the box.
 * - **side**: the pointer is on a box's edge. The end goes exactly where the pointer is along it (Visio's glue to
 *   shape geometry), pulled onto an eighth of the side only when it's within a few pixels of one, so lines can be
 *   lined up without the end jumping from eighth to eighth.
 * - **shape**: the pointer is anywhere inside a box (Visio's dynamic glue). Both ends will go to the sides that face
 *   each other, as when a line is dropped on a box; `side` is null.
 *
 * Anywhere else nothing is caught and the end just follows the pointer. Boxes and the pointer are in canvas
 * coordinates; the reaches are in screen pixels, divided by `zoom`, so they feel the same at any zoom.
 */

export interface GlueBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Glue {
  kind: "point" | "side" | "shape";
  nodeId: string;
  /** Null for shape glue: the facing sides are worked out when it's dropped. */
  side: ConnectionSide | null;
  /** Where along the side, 0–1 (left or top first), when it isn't the middle. */
  along?: number;
  /** Where the end goes, in canvas coordinates. */
  at: Position;
}

/** Screen pixels from a side's middle dot that still glue to it. */
export const POINT_REACH = 12;
/** Screen pixels from a box's edge that glue to that point of the edge. */
export const EDGE_REACH = 8;
/** Screen pixels along an edge within which the end settles on an eighth of the side. */
export const EIGHTH_REACH = 5;

const SIDES: ConnectionSide[] = ["top", "right", "bottom", "left"];

/** The point `along` (0–1) a box's side, in canvas coordinates. */
export function pointOnSide(box: GlueBox, side: ConnectionSide, along = 0.5): Position {
  switch (side) {
    case "top":
      return { x: box.x + box.width * along, y: box.y };
    case "bottom":
      return { x: box.x + box.width * along, y: box.y + box.height };
    case "left":
      return { x: box.x, y: box.y + box.height * along };
    case "right":
      return { x: box.x + box.width, y: box.y + box.height * along };
  }
}

const horizontal = (side: ConnectionSide) => side === "top" || side === "bottom";

export function findGlue(pointer: Position, boxes: Iterable<GlueBox>, zoom = 1): Glue | null {
  const scale = zoom > 0 ? zoom : 1;
  const pointReach = POINT_REACH / scale;
  const edgeReach = EDGE_REACH / scale;
  const eighthReach = EIGHTH_REACH / scale;

  let point: { glue: Glue; gap: number } | null = null;
  let edge: { glue: Glue; gap: number } | null = null;
  let inside: { glue: Glue; area: number } | null = null;

  for (const box of boxes) {
    if (box.width <= 0 || box.height <= 0) continue;
    for (const side of SIDES) {
      const dot = pointOnSide(box, side);
      const gap = Math.hypot(pointer.x - dot.x, pointer.y - dot.y);
      if (gap <= pointReach && (!point || gap < point.gap)) point = { glue: { kind: "point", nodeId: box.id, side, at: dot }, gap };

      // Distance to the edge's line, and how far along it the pointer is.
      const length = horizontal(side) ? box.width : box.height;
      const offset = horizontal(side) ? pointer.x - box.x : pointer.y - box.y;
      const edgeAt = pointOnSide(box, side, 0);
      const gapToEdge = horizontal(side) ? Math.abs(pointer.y - edgeAt.y) : Math.abs(pointer.x - edgeAt.x);
      if (gapToEdge > edgeReach || offset < 0 || offset > length) continue;
      let along = offset / length;
      const eighth = Math.round(along * 8) / 8;
      if (Math.abs(eighth - along) * length <= eighthReach) along = eighth;
      // Keep off the corners, where it would be unclear which side it's on.
      along = Math.min(0.96, Math.max(0.04, along));
      if (!edge || gapToEdge < edge.gap) {
        edge = {
          glue: { kind: "side", nodeId: box.id, side, at: pointOnSide(box, side, along), ...(along !== 0.5 ? { along } : {}) },
          gap: gapToEdge,
        };
      }
    }
    const within = pointer.x > box.x && pointer.x < box.x + box.width && pointer.y > box.y && pointer.y < box.y + box.height;
    const area = box.width * box.height;
    // The innermost box under the pointer: a component inside a container wins over the container.
    if (within && (!inside || area < inside.area)) inside = { glue: { kind: "shape", nodeId: box.id, side: null, at: pointer }, area };
  }
  return point?.glue ?? edge?.glue ?? inside?.glue ?? null;
}
