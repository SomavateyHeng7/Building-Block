"use client";

import { useStore, type ConnectionLineComponentProps, type Position as Side } from "@xyflow/react";
import { connectionPath } from "@/lib/diagram/layout/flowAdapter";
import { findGlue } from "@/lib/diagram/layout/glue";
import { glueBoxes, gluedLine } from "./glueTargets";

/**
 * The line drawn while dragging out a new connection. It has the same shape (right angles) and arrowhead as the
 * connection it becomes, so letting go doesn't swap one line for another. It follows the pointer exactly; near a
 * box it shows Visio's glue, the way the line will be joined if let go: the box outlined, and the end on its dot,
 * on the point of its edge under the pointer, or (anywhere inside a component) on the side facing the line's start.
 * Dashed while it's loose; solid once it has caught something.
 */
export default function ConnectionPreview({ fromNode, fromX, fromY, fromPosition, toX, toY, toPosition, toHandle, connectionStatus, pointer }: ConnectionLineComponentProps) {
  const zoom = useStore((state) => state.transform[2]);
  const nodeLookup = useStore((state) => state.nodeLookup);
  const invalid = connectionStatus === "invalid";
  const color = invalid ? "#dc2626" : "#2563eb";

  // React Flow catches a dot itself (`connectionRadius`); otherwise, the edge or box under the pointer.
  const boxes = toHandle ? [] : glueBoxes(nodeLookup, [fromNode.id]);
  const glue = toHandle ? null : findGlue(pointer, boxes, zoom);
  const caughtBox = glue ? boxes.find((box) => box.id === glue.nodeId) : undefined;
  // Dropped inside a component, both ends go on the facing sides; dropped inside a container, a new component is
  // added there instead (`handleConnectEnd`), so the line just follows the pointer.
  const shapeGlue = glue?.kind === "shape" && nodeLookup.get(glue.nodeId)?.type === "block";
  // The start's box: shape glue moves the start too, onto the side facing the box, exactly as letting go will.
  const fromInternal = nodeLookup.get(fromNode.id);
  const [fromBox] = shapeGlue && fromInternal ? glueBoxes(new Map([[fromNode.id, fromInternal]])) : [];
  const line = glue && (glue.side || shapeGlue) ? gluedLine(glue, boxes, fromBox, "target") : null;

  const from = line?.fixed ? { ...line.fixed.at, side: line.fixed.side as Side } : { x: fromX, y: fromY, side: fromPosition };
  const to = line ? { ...line.free.at, side: (line.free.side ?? toPosition) as Side } : { x: toX, y: toY, side: toPosition };
  const caught = (!!toHandle && !invalid) || !!line;
  const { path } = connectionPath({ sourceX: from.x, sourceY: from.y, sourcePosition: from.side, targetX: to.x, targetY: to.y, targetPosition: to.side }, "step");

  return (
    <g className="bb-connection-preview">
      <defs>
        <marker id="bb-preview-arrow" viewBox="-10 -10 20 20" markerWidth="16" markerHeight="16" orient="auto-start-reverse" refX="0" refY="0" markerUnits="userSpaceOnUse">
          <polyline points="-5,-4 0,0 -5,4 -5,-4" fill={color} stroke={color} strokeWidth="1" strokeLinejoin="round" strokeLinecap="round" />
        </marker>
      </defs>
      {line && caughtBox && (
        <rect
          x={caughtBox.x - 3 / zoom}
          y={caughtBox.y - 3 / zoom}
          width={caughtBox.width + 6 / zoom}
          height={caughtBox.height + 6 / zoom}
          rx={4 / zoom}
          fill="none"
          stroke={color}
          strokeWidth={(shapeGlue ? 2.5 : 1.5) / zoom}
          strokeDasharray={shapeGlue ? undefined : `${4 / zoom} ${3 / zoom}`}
        />
      )}
      <path d={path} fill="none" stroke={color} strokeWidth={caught ? 2.5 : 1.75} strokeDasharray={caught ? undefined : "6 4"} markerEnd="url(#bb-preview-arrow)" />
      {caught && !shapeGlue && <rect x={to.x - 4.5 / zoom} y={to.y - 4.5 / zoom} width={9 / zoom} height={9 / zoom} fill={color} stroke="#ffffff" strokeWidth={1.5 / zoom} />}
    </g>
  );
}
