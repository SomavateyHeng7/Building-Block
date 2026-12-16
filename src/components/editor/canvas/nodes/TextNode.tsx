"use client";

import { useShiftHeld } from "../../shared/shiftKey";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { NodeResizer, type Node, type NodeProps } from "@xyflow/react";
import { MIN_NODE_SIZE } from "@/lib/diagram/layout/layout";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import type { LegendEntry, TextNodeData } from "@/lib/diagram/types";
import { CommentMarker } from "./CommentMarker";
import { useReadOnly } from "@/components/editor/shared/viewMode";
import { useRenameRequested } from "./renameRequest";
import { FreeLineNode } from "./FreeLineNode";

export type TextFlowNode = Node<TextNodeData, "text">;

export const DEFAULT_FONT_SIZE = 14;

/**
 * A free text box on the canvas: double-click (or start typing once it's selected and Enter is pressed) to
 * write in it. Enter adds a line; Ctrl/⌘+Enter, Esc or clicking away finishes.
 */
function TextNodeComponent(props: NodeProps<TextFlowNode>) {
  const { id, data, selected, width, height } = props;
  // A free line is a text box drawn as a line (`TextNodeData.line`).
  if (data.line) return <FreeLineNode id={id} data={data} line={data.line} selected={!!selected} width={width ?? 160} height={height ?? 16} />;
  return <PlainTextNode {...props} />;
}

function PlainTextNode({ id, data, selected, height }: NodeProps<TextFlowNode>) {
  const updateNodeLabel = useDiagramStore((state) => state.updateNodeLabel);
  const content = useRef<HTMLDivElement>(null);
  const readOnly = useReadOnly();
  // Shift+resize keeps the proportions, as in Visio.
  const keepRatio = useShiftHeld((state) => state.held);
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);
  // The right-click menu's Rename, or F2, opens it as double-clicking does.
  const startEditing = useCallback(() => {
    if (readOnly) return;
    cancelled.current = false;
    setEditing(true);
  }, [readOnly]);
  useRenameRequested(id, startEditing);

  const style = {
    fontSize: data.fontSize ?? DEFAULT_FONT_SIZE,
    textAlign: data.align ?? "left",
    fontWeight: data.bold ? 600 : 400,
    lineHeight: 1.35,
  } as const;
  const empty = !data.label.trim();
  const legend = useLegendEntries(data.legend);

  /** Grows the box (never shrinks it) so every line of text shows. Layout pixels: the canvas zoom doesn't count. */
  function growToFit(element: HTMLElement | null) {
    if (!element || readOnly || !height) return;
    const needed = Math.ceil(element.scrollHeight);
    if (needed > height) useDiagramStore.getState().setNodeGeometry(id, { height: needed });
  }

  // Text changed from the panel, or a bigger font: keep it all visible.
  useLayoutEffect(() => {
    if (!editing) growToFit(content.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.label, data.fontSize, data.bold, editing, legend?.length]);

  return (
    <div
      className={`bb-text-node relative h-full w-full rounded-sm text-zinc-900 dark:text-zinc-100 ${
        selected ? "outline outline-1 outline-blue-600" : editing ? "" : "hover:outline hover:outline-1 hover:outline-dashed hover:outline-zinc-400"
      }`}
      onDoubleClick={() => {
        if (readOnly) return;
        cancelled.current = false;
        setEditing(true);
      }}
    >
      <NodeResizer
        keepAspectRatio={keepRatio}
        minWidth={MIN_NODE_SIZE.text.width}
        minHeight={MIN_NODE_SIZE.text.height}
        isVisible={selected && !readOnly && !editing}
      />
      <CommentMarker id={id} />
      {editing ? (
        <textarea
          autoFocus
          className="nodrag nopan nowheel h-full w-full resize-none overflow-hidden bg-white/80 px-1 py-0.5 outline-none dark:bg-zinc-950/80"
          style={style}
          defaultValue={data.label}
          onFocus={(event) => event.currentTarget.select()}
          onInput={(event) => growToFit(event.currentTarget)}
          onBlur={(event) => {
            if (!cancelled.current) updateNodeLabel(id, event.target.value);
            setEditing(false);
          }}
          onKeyDown={(event) => {
            // Keep the canvas's shortcuts (Delete, arrows, B, C, T) out of the text being written.
            event.stopPropagation();
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.blur();
            if (event.key === "Escape") {
              cancelled.current = true;
              event.currentTarget.blur();
            }
          }}
        />
      ) : (
        <div
          ref={content}
          className={`h-full w-full overflow-hidden whitespace-pre-wrap break-words px-1 py-0.5 ${empty ? "italic text-zinc-400" : ""}`}
          style={style}
        >
          {legend ? (
            <LegendList title={data.label} entries={legend} fontSize={style.fontSize} bold={!!data.bold} readOnly={readOnly} />
          ) : empty ? (
            readOnly ? "" : "Double-click to write"
          ) : (
            data.label
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The categories a legend box lists: every entry, or those a box on this canvas is coloured with, in the legend's
 * order. Undefined for a plain text box. Only the keys used are subscribed to, so moving boxes doesn't redraw it.
 */
function useLegendEntries(mode: TextNodeData["legend"]): LegendEntry[] | undefined {
  const legend = useDiagramStore((state) => state.diagram.legend);
  const usedKeys = useDiagramStore((state) =>
    mode === "used"
      ? [...new Set(getActiveSection(state.diagram).nodes.flatMap((node) => (node.data.colorKey ? [node.data.colorKey] : [])))].sort().join("\n")
      : "",
  );
  return useMemo(() => {
    if (!mode) return undefined;
    if (mode === "all") return legend;
    const used = new Set(usedKeys.split("\n"));
    return legend.filter((entry) => used.has(entry.key));
  }, [mode, legend, usedKeys]);
}

/** A legend box's title, then a swatch and a name per category. Colours are inline, so exports keep them. */
function LegendList({
  title,
  entries,
  fontSize,
  bold,
  readOnly,
}: {
  title: string;
  entries: LegendEntry[];
  fontSize: number;
  bold: boolean;
  readOnly: boolean;
}) {
  const swatch = Math.round(fontSize * 0.95);
  return (
    <div className="flex flex-col" style={{ gap: Math.round(fontSize * 0.35), whiteSpace: "normal" }}>
      {title.trim() && <div style={{ fontWeight: bold ? 600 : 400 }}>{title}</div>}
      {entries.length ? (
        entries.map((entry) => (
          <div key={entry.key} className="flex items-center" style={{ gap: Math.round(fontSize * 0.5), fontWeight: 400, fontSize: Math.max(10, fontSize - 1) }}>
            <span
              aria-hidden
              className="shrink-0 rounded-sm"
              style={{ width: swatch, height: swatch, backgroundColor: entry.color, border: "1px solid rgba(0,0,0,0.2)" }}
            />
            <span className="min-w-0">{entry.label}</span>
          </div>
        ))
      ) : (
        !readOnly && <div className="text-xs font-normal italic text-zinc-400">No categories used on this canvas yet</div>
      )}
    </div>
  );
}

export default memo(TextNodeComponent);
