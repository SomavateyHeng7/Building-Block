"use client";

import type { ConnectionLineComponentProps } from "@xyflow/react";
import { connectionPath } from "@/lib/diagram/layout/flowAdapter";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { isFlowchart } from "@/lib/diagram/shapes";

/**
 * The line drawn while dragging out a new connection. It has the same shape (curved; right angles in a flowchart)
 * and arrowhead as the connection it becomes, so letting go doesn't swap one line for another. Dashed while it's loose; solid and
 * blue once it has caught a box's dot.
 */
export default function ConnectionPreview({ fromX, fromY, fromPosition, toX, toY, toPosition, toHandle, connectionStatus }: ConnectionLineComponentProps) {
  const flowchart = useDiagramStore((state) => isFlowchart(getActiveSection(state.diagram).nodes));
  const caught = !!toHandle && connectionStatus !== "invalid";
  const color = connectionStatus === "invalid" ? "#dc2626" : "#2563eb";
  const { path } = connectionPath({ sourceX: fromX, sourceY: fromY, sourcePosition: fromPosition, targetX: toX, targetY: toY, targetPosition: toPosition }, flowchart ? "step" : "curved");

  return (
    <g className="bb-connection-preview">
      <defs>
        <marker id="bb-preview-arrow" viewBox="-10 -10 20 20" markerWidth="16" markerHeight="16" orient="auto-start-reverse" refX="0" refY="0" markerUnits="userSpaceOnUse">
          <polyline points="-5,-4 0,0 -5,4 -5,-4" fill={color} stroke={color} strokeWidth="1" strokeLinejoin="round" strokeLinecap="round" />
        </marker>
      </defs>
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={caught ? 2.5 : 1.75}
        strokeDasharray={caught ? undefined : "6 4"}
        markerEnd="url(#bb-preview-arrow)"
      />
      {caught && <circle cx={toX} cy={toY} r={5} fill={color} stroke="#ffffff" strokeWidth={2} />}
    </g>
  );
}
