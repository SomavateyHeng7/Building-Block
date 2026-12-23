"use client";

import { layOutThoroughly, useThoroughLayout } from "../shared/thoroughLayout";
import { toast } from "@/lib/editor/toast";
import { AltTextField, FieldsSection, LayerPicker, LinkedViews, LockSwitch, ShowOnTab } from "./ShapeSettings";
import { CanvasViewSection, FieldsManager, LayersSection, TabAltText } from "./DiagramSettings";
import { ACTION_BUTTON, DELETE_BUTTON, FIELD, FIELD_LABEL, PANEL, SECTION_TITLE, SwitchRow } from "./panelParts";
import { useReactFlow } from "@xyflow/react";
import { safeWebAddress } from "@/lib/diagram/features/webAddress";
import CommentsSection from "./CommentsSection";
import { useRef, useState, type ReactNode } from "react";
import { useTheme } from "next-themes";
import { getActiveSection, selectedEdgeIdsOf, useDiagramStore, type ActiveView, type ConnectionPatch } from "@/lib/diagram/store";
import { suggestConnectionSides, type ArrangeOp } from "@/lib/diagram/layout/layout";
import { connectionCaption } from "@/lib/diagram/layout/flowAdapter";
import type {
  BlockColorKey,
  BlockNodeData,
  BlockTextStyle,
  LineEndMark,
  ConnectionArrowhead,
  ConnectionDirection,
  ConnectionLineStyle,
  ConnectionWeight,
  ConnectionShape,
  ContainerNodeData,
  DiagramEdge,
  DiagramNode,
  FreeLine,
  TextAlign,
  TextNodeData,
  ContainerStyle,
  HeaderAlign,
  HeaderPosition,
  LabelPlace,
  LegendEntry,
  NodeDetails,
  OutlineStyle,
} from "@/lib/diagram/types";
import { COMPONENT_ICONS } from "@/lib/diagram/features/componentIcons";
import { MAX_CUSTOM_ICONS, iconFromFile, iconNameFromFile, isCustomIconKey } from "@/lib/diagram/features/customIcons";
import { defaultLabel, isSequenceSection, tidyName } from "@/lib/diagram/factory";
import { Icon } from "../shared/Icon";
import { ComponentIcon, NOTE_KINDS, NOTES_FIELD_ID, type NoteKind } from "../canvas/nodes/BlockNode";
import ColorPicker from "./ColorPicker";
import { requestDelete, ungroup } from "../shared/deletePrompt";
import SequencePanel from "../sequence/SequencePanel";
import { ShapeIcon } from "../Sidebar";
import { ALL_SHAPES, shapeInfo } from "@/lib/diagram/shapes";
import { labelPlaceInfo } from "@/lib/diagram/layout/labelPlace";
import { readableTextOn } from "@/lib/diagram/palette";
import { LINE_ENDS, lineEnds, withLineEnd } from "@/lib/diagram/lineEnds";
import { DEFAULT_FONT_SIZE } from "../canvas/nodes/TextNode";
import { addL1ContextAndShow, focusNodes, goTo } from "../canvas/canvasFocus";
import { connectionSuggestions, isAsyncProtocol, l1Neighbours, landscapeSummary, protocolChips } from "@/lib/diagram/features/levelTools";

const DETAIL_FIELDS: {
  key: Exclude<keyof NodeDetails, "fields" | "alt">;
  label: string;
  placeholder: string;
  multiline?: boolean;
  blockOnly?: boolean;
}[] = [
  { key: "technology", label: "Technology", placeholder: "e.g. Java / Spring Boot, Kafka", blockOnly: true },
  { key: "owner", label: "Owner", placeholder: "Team, vendor or contact" },
  { key: "description", label: "Description", placeholder: "What it does and why it's here", multiline: true },
  { key: "notes", label: "Notes", placeholder: "Assumptions, risks, open questions", multiline: true },
  { key: "link", label: "Link", placeholder: "https://… ticket, decision record or document" },
];

const ARRANGE_GROUPS: { title: string; ops: { op: ArrangeOp; label: string; icon: string }[] }[] = [
  {
    title: "Align",
    ops: [
      { op: "align-left", label: "Align left edges", icon: "M4 3v18M8 7h12M8 17h7" },
      { op: "align-center", label: "Align horizontal centers", icon: "M12 3v18M6 7h12M8 17h8" },
      { op: "align-right", label: "Align right edges", icon: "M20 3v18M4 7h12M9 17h7" },
      { op: "align-top", label: "Align top edges", icon: "M3 4h18M7 8v12M17 8v7" },
      { op: "align-middle", label: "Align vertical centers", icon: "M3 12h18M7 6v12M17 8v8" },
      { op: "align-bottom", label: "Align bottom edges", icon: "M3 20h18M7 4v12M17 9v7" },
    ],
  },
  {
    title: "Distribute & size",
    ops: [
      { op: "distribute-horizontal", label: "Distribute horizontally (even gaps)", icon: "M4 4v16M20 4v16M10 8v8M14 8v8" },
      { op: "distribute-vertical", label: "Distribute vertically (even gaps)", icon: "M4 4h16M4 20h16M8 10h8M8 14h8" },
      { op: "same-width", label: "Make same width (widest)", icon: "M3 12h18M6 9l-3 3 3 3M18 9l3 3-3 3" },
      { op: "same-height", label: "Make same height (tallest)", icon: "M12 3v18M9 6l3-3 3 3M9 18l3 3 3-3" },
    ],
  },
];


/** The panel's title line, with room at the end for the panel's own controls (e.g. collapse). */
function PanelTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className={SECTION_TITLE}>{children}</h2>
      {action}
    </div>
  );
}

const HEADER_POSITIONS: { value: HeaderPosition; label: string; icon: string }[] = [
  { value: "top", label: "Top", icon: "M4 4h16v16H4zM4 9h16" },
  { value: "bottom", label: "Bottom", icon: "M4 4h16v16H4zM4 15h16" },
  { value: "left", label: "Left", icon: "M4 4h16v16H4zM9 4v16" },
  { value: "right", label: "Right", icon: "M4 4h16v16H4zM15 4v16" },
];

const OUTLINE_STYLES: { value: OutlineStyle; label: string; icon: string }[] = [
  { value: "solid", label: "Solid", icon: "M3 12h18" },
  { value: "dashed", label: "Dashed", icon: "M3 12h4M10 12h4M17 12h4" },
];

/** A row of toggle buttons where exactly one is pressed. */
function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string; icon?: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-md border border-zinc-300 p-0.5 dark:border-zinc-700">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={option.label}
            onClick={() => onChange(option.value)}
            className={`flex flex-1 items-center justify-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium ${
              active
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
            }`}
          >
            {option.icon ? (
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path d={option.icon} />
              </svg>
            ) : (
              option.label
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * A whole-pixel number field. Typing changes the value as soon as it's a number; arrow keys step by 1
 * (Shift: 10). What's typed is kept while the field has focus, so "-" or a cleared field doesn't jump back.
 */
function PixelField({ label, value, onChange, title }: { label: string; value: number; onChange: (value: number) => void; title?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex min-w-0 items-center gap-1 rounded-md border border-zinc-300 bg-white pl-2 text-xs font-medium text-zinc-500 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-900" title={title}>
      {label}
      <input
        type="number"
        inputMode="numeric"
        step={1}
        className="w-full min-w-0 bg-transparent py-1.5 pr-1 font-mono text-sm font-normal text-zinc-900 outline-none dark:text-zinc-100"
        value={draft ?? String(Math.round(value))}
        onFocus={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => setDraft(null)}
        onChange={(event) => {
          setDraft(event.target.value);
          const parsed = Number(event.target.value);
          if (event.target.value.trim() && Number.isFinite(parsed)) onChange(parsed);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if ((event.key === "ArrowUp" || event.key === "ArrowDown") && event.shiftKey) {
            event.preventDefault();
            const next = Math.round(value) + (event.key === "ArrowUp" ? 10 : -10);
            setDraft(String(next));
            onChange(next);
          }
        }}
      />
      <span className="pr-2 text-[10px] text-zinc-400">px</span>
    </label>
  );
}

/** Exact position and size, to the pixel. A component in a container is placed relative to the container. */
function GeometryFields({ node, parent }: { node: DiagramNode; parent?: DiagramNode }) {
  const setNodeGeometry = useDiagramStore((state) => state.setNodeGeometry);
  return (
    <div className={FIELD_LABEL}>
      <span>
        Position &amp; size
        {parent && <span className="font-normal text-zinc-400"> · relative to {parent.data.label}</span>}
      </span>
      <div className="grid grid-cols-2 gap-1.5">
        <PixelField label="X" title="Distance from the left" value={node.position.x} onChange={(x) => setNodeGeometry(node.id, { x })} />
        <PixelField label="Y" title="Distance from the top" value={node.position.y} onChange={(y) => setNodeGeometry(node.id, { y })} />
        <PixelField label="W" title="Width" value={node.size.width} onChange={(width) => setNodeGeometry(node.id, { width })} />
        <PixelField label="H" title="Height" value={node.size.height} onChange={(height) => setNodeGeometry(node.id, { height })} />
      </div>
      <span className="text-[11px] font-normal text-zinc-400">
        Arrow keys move 1 px (Shift: 10). Hold Alt and point at another box to measure the gap.
      </span>
    </div>
  );
}

const TEXT_ALIGN_OPTIONS: { value: TextAlign; label: string; icon: string }[] = [
  { value: "left", label: "Left", icon: "M4 6h16M4 12h10M4 18h13" },
  { value: "center", label: "Centre", icon: "M4 6h16M7 12h10M5.5 18h13" },
  { value: "right", label: "Right", icon: "M4 6h16M10 12h10M7 18h13" },
];
const FONT_SIZES = [10, 12, 14, 16, 20, 24, 32, 48];

/** A text box: what it says and how it looks. */
/** A free line (`TextNodeData.line`): its caption, ends, colour, weight and dashes. */
function FreeLinePanel({ node, data, line, action }: { node: DiagramNode; data: TextNodeData; line: FreeLine; action?: ReactNode }) {
  const updateNodeLabel = useDiagramStore((state) => state.updateNodeLabel);
  const updateFreeLine = useDiagramStore((state) => state.updateFreeLine);
  const { resolvedTheme } = useTheme();
  return (
    <div className={PANEL}>
      <PanelTitle action={action}>Line</PanelTitle>
      <label className={FIELD_LABEL}>
        Caption
        <input className={FIELD} placeholder="None" value={data.label} onChange={(event) => updateNodeLabel(node.id, event.target.value)} />
      </label>
      <div className={FIELD_LABEL}>
        Line ends
        <div className="grid grid-cols-2 gap-2">
          {(["start", "end"] as const).map((which) => (
            <label key={which} className="flex flex-col gap-1 text-[11px] font-normal text-zinc-500">
              {which === "start" ? "Start" : "End"}
              <select
                className={FIELD}
                aria-label={which === "start" ? "Mark at the start" : "Mark at the end"}
                value={(which === "start" ? line.startMark : line.endMark) ?? "none"}
                onChange={(event) => updateFreeLine(node.id, { [which === "start" ? "startMark" : "endMark"]: event.target.value as LineEndMark })}
              >
                {(["Arrows", "UML", "Crow's foot"] as const).map((group) => (
                  <optgroup key={group} label={group}>
                    {LINE_ENDS.filter((info) => info.group === group).map((info) => (
                      <option key={info.mark} value={info.mark}>
                        {info.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          ))}
        </div>
        <span className="text-[11px] font-normal text-zinc-400">Drag the blue dots at its ends to move them; hold Shift to keep it level, upright or at 45°.</span>
      </div>
      <div className={FIELD_LABEL}>
        Line
        <Segmented label="Line" options={LINE_OPTIONS} value={line.style ?? "solid"} onChange={(style) => updateFreeLine(node.id, { style: style === "solid" ? undefined : style })} />
      </div>
      <div className={FIELD_LABEL}>
        Colour and thickness
        <div className="flex items-center gap-2">
          <ColorPicker
            size="md"
            label="Line colour"
            value={line.color ?? (resolvedTheme === "dark" ? DEFAULT_LINE_COLOR.dark : DEFAULT_LINE_COLOR.light)}
            onChange={(color) => updateFreeLine(node.id, { color })}
          />
          <div className="flex-1">
            <Segmented
              label="Line thickness"
              options={WEIGHT_OPTIONS}
              value={line.weight ?? "normal"}
              onChange={(weight) => updateFreeLine(node.id, { weight: weight === "normal" ? undefined : weight })}
            />
          </div>
        </div>
      </div>
      <LockSwitch ids={[node.id]} />
      <LayerPicker ids={[node.id]} />
      <CommentsSection targetId={node.id} />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => requestDelete([node.id])} className={DELETE_BUTTON}>
          <Icon name="trash" className="h-3.5 w-3.5" />
          Delete line
        </button>
      </div>
    </div>
  );
}

function TextPanel({ node, data, action }: { node: DiagramNode; data: TextNodeData; action?: ReactNode }) {
  const updateNodeLabel = useDiagramStore((state) => state.updateNodeLabel);
  const updateTextStyle = useDiagramStore((state) => state.updateTextStyle);
  const fontSize = data.fontSize ?? DEFAULT_FONT_SIZE;
  const parent = useDiagramStore((state) =>
    node.parentId ? getActiveSection(state.diagram).nodes.find((candidate) => candidate.id === node.parentId) : undefined,
  );
  return (
    <div className={PANEL}>
      <PanelTitle action={action}>{data.legend ? "Legend box" : "Text box"}</PanelTitle>
      {data.legend && (
        <div className={FIELD_LABEL}>
          Shows
          <Segmented
            label="Categories shown"
            options={[
              { value: "used" as const, label: "Used here" },
              { value: "all" as const, label: "Every category" },
            ]}
            value={data.legend}
            onChange={(legend) => updateTextStyle(node.id, { legend })}
          />
          <span className="text-[11px] font-normal text-zinc-400">
            It follows the legend: rename, recolour or reorder categories in the Legend panel and it keeps up.
          </span>
        </div>
      )}
      <label className={FIELD_LABEL}>
        {data.legend ? "Title" : "Text"}
        <textarea
          rows={4}
          className={`${FIELD} field-sizing-content max-h-80 min-h-20 resize-y`}
          value={data.label}
          onChange={(event) => updateNodeLabel(node.id, event.target.value)}
        />
      </label>
      <div className={FIELD_LABEL}>
        Size
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Font size"
            className={`${FIELD} flex-1`}
            value={FONT_SIZES.includes(fontSize) ? fontSize : ""}
            onChange={(event) => updateTextStyle(node.id, { fontSize: Number(event.target.value) === DEFAULT_FONT_SIZE ? undefined : Number(event.target.value) })}
          >
            {!FONT_SIZES.includes(fontSize) && <option value="">{fontSize} px</option>}
            {FONT_SIZES.map((size) => (
              <option key={size} value={size}>
                {size} px{size === DEFAULT_FONT_SIZE ? " (default)" : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-pressed={!!data.bold}
            title="Bold"
            onClick={() => updateTextStyle(node.id, { bold: data.bold ? undefined : true })}
            className={`rounded-md border px-3 py-1.5 text-sm font-bold ${
              data.bold
                ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                : "border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
            }`}
          >
            B
          </button>
        </div>
      </div>
      <div className={FIELD_LABEL}>
        Align
        <Segmented
          label="Align"
          options={TEXT_ALIGN_OPTIONS}
          value={data.align ?? "left"}
          onChange={(align) => updateTextStyle(node.id, { align: align === "left" ? undefined : align })}
        />
      </div>
      <GeometryFields node={node} parent={parent} />
      <LockSwitch ids={[node.id]} />
      <LayerPicker ids={[node.id]} />
      <CommentsSection targetId={node.id} />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => requestDelete([node.id])} className={DELETE_BUTTON}>
          <Icon name="trash" className="h-3.5 w-3.5" />
          {data.legend ? "Delete legend box" : "Delete text box"}
        </button>
      </div>
    </div>
  );
}

/** Header placement and outline for a container. */
function ContainerStyleControls({
  id,
  data,
  legend,
  onChange,
}: {
  id: string;
  data: ContainerNodeData;
  legend: LegendEntry[];
  onChange: (id: string, patch: ContainerStyle) => void;
}) {
  const headerPosition = data.headerPosition ?? "top";
  const vertical = headerPosition === "left" || headerPosition === "right";
  const alignOptions: { value: HeaderAlign; label: string }[] = vertical
    ? [
        { value: "start", label: "Top" },
        { value: "center", label: "Middle" },
        { value: "end", label: "Bottom" },
      ]
    : [
        { value: "start", label: "Left" },
        { value: "center", label: "Center" },
        { value: "end", label: "Right" },
      ];
  const categoryColor = legend.find((entry) => entry.key === data.colorKey)?.color;
  const outlineColor = data.outlineColor ?? categoryColor ?? "#9ca3af";

  return (
    <>
      <div className={FIELD_LABEL}>
        Header
        <Segmented
          label="Header position"
          options={HEADER_POSITIONS}
          value={headerPosition}
          onChange={(value) => onChange(id, { headerPosition: value })}
        />
        <Segmented
          label="Header alignment"
          options={alignOptions}
          value={data.headerAlign ?? "start"}
          onChange={(value) => onChange(id, { headerAlign: value })}
        />
      </div>

      <div className={FIELD_LABEL}>
        Outline
        <div className="flex items-center gap-2">
          <ColorPicker
            size="md"
            label="Outline colour"
            value={outlineColor}
            onChange={(color) => onChange(id, { outlineColor: color })}
          />
          <div className="flex-1">
            <Segmented
              label="Outline style"
              options={OUTLINE_STYLES}
              value={data.outlineStyle ?? "solid"}
              onChange={(value) => onChange(id, { outlineStyle: value })}
            />
          </div>
        </div>
        {data.outlineColor && (
          <button
            type="button"
            className="self-start text-[11px] font-normal text-blue-600 hover:underline dark:text-blue-400"
            onClick={() => onChange(id, { outlineColor: undefined })}
          >
            {categoryColor ? "Use category color" : "Reset to default"}
          </button>
        )}
      </div>
    </>
  );
}

/** The places as they lie round and in the shape: five across and five down, the corners left empty. */
const PLACE_GRID: (LabelPlace | null)[] = [
  null, null, "outside-top", null, null,
  null, "top-left", "top", "top-right", null,
  "outside-left", "left", "center", "right", "outside-right",
  null, "bottom-left", "bottom", "bottom-right", null,
  null, null, "outside-bottom", null, null,
];

/** Where the name goes in or beside the shape (Visio's text block), picked on a small map of it. */
function LabelPlacePicker({ data, onChange }: { data: BlockNodeData; onChange: (patch: BlockTextStyle) => void }) {
  const current = labelPlaceInfo(data.labelPlace);
  return (
    <div className={FIELD_LABEL}>
      Text position
      <div className="flex items-center gap-3">
        <div role="group" aria-label="Text position" className="relative grid w-30 shrink-0 grid-cols-5">
          {/* The shape: the nine places in the middle are inside it. */}
          <span aria-hidden className="pointer-events-none absolute inset-6 rounded border border-zinc-400 dark:border-zinc-500" />
          {PLACE_GRID.map((place, index) => {
            if (!place) return <span key={index} className="h-6 w-6" />;
            const { label } = labelPlaceInfo(place);
            const on = place === current.value;
            return (
              <button
                key={place}
                type="button"
                aria-pressed={on}
                aria-label={label}
                title={label}
                className="group flex h-6 min-h-0 w-6 items-center justify-center rounded hover:bg-zinc-100 dark:hover:bg-zinc-800"
                onClick={() => onChange({ labelPlace: place === "center" ? undefined : place, labelOffset: undefined })}
              >
                <span className={`rounded-sm ${on ? "h-2 w-4 bg-blue-600 dark:bg-blue-400" : "h-1 w-2.5 bg-zinc-300 group-hover:bg-zinc-500 dark:bg-zinc-600"}`} />
              </button>
            );
          })}
        </div>
        <span className="text-[11px] font-normal text-zinc-400">
          {current.label}
          {data.labelOffset ? ", moved" : ""}. Or drag the yellow handle by the name on the canvas.
        </span>
      </div>
    </div>
  );
}

/**
 * A component's text and outline (Visio's Font and Line), and turning it a quarter: for one component, or every
 * selected one (`ids`), showing the first one's values.
 */
function BlockStyleControls({ ids, data, fill }: { ids: string[]; data: BlockNodeData; fill: string }) {
  const updateBlockStyle = useDiagramStore((state) => state.updateBlockStyle);
  const rotateNodes = useDiagramStore((state) => state.rotateNodes);
  const set = (patch: BlockTextStyle) => updateBlockStyle(ids, patch);
  const toggle = "rounded px-2 py-1 text-xs";
  const on = "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900";
  const off = "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800";
  const custom = data.textColor || data.fontSize || data.bold || data.italic;
  return (
    <>
      <div className={FIELD_LABEL}>
        Text
        <div className="flex items-center gap-2">
          <ColorPicker size="md" label="Text colour" value={data.textColor ?? readableTextOn(fill)} onChange={(textColor) => set({ textColor })} />
          <input
            type="number"
            aria-label="Text size"
            title="Text size, in pixels"
            min={8}
            max={96}
            className={`${FIELD} w-16`}
            value={data.fontSize ?? 12}
            onChange={(event) => {
              const size = Math.round(Number(event.target.value));
              if (size >= 8 && size <= 96) set({ fontSize: size === 12 ? undefined : size });
            }}
          />
          <div className="flex rounded-md border border-zinc-300 p-0.5 dark:border-zinc-700">
            <button type="button" aria-pressed={!!data.bold} aria-label="Bold" title="Bold" className={`${toggle} font-bold ${data.bold ? on : off}`} onClick={() => set({ bold: !data.bold })}>
              B
            </button>
            <button type="button" aria-pressed={!!data.italic} aria-label="Italic" title="Italic" className={`${toggle} italic ${data.italic ? on : off}`} onClick={() => set({ italic: !data.italic })}>
              I
            </button>
          </div>
        </div>
        {custom && (
          <button
            type="button"
            className="self-start text-[11px] font-normal text-blue-600 hover:underline dark:text-blue-400"
            onClick={() => set({ textColor: undefined, fontSize: undefined, bold: undefined, italic: undefined })}
          >
            Reset text
          </button>
        )}
      </div>
      <LabelPlacePicker data={data} onChange={set} />
      <div className={FIELD_LABEL}>
        Outline
        <div className="flex items-center gap-2">
          <ColorPicker size="md" label="Outline colour" value={data.outlineColor ?? "#71717a"} onChange={(outlineColor) => set({ outlineColor })} />
          <div className="flex-1">
            <Segmented
              label="Outline style"
              options={OUTLINE_STYLES}
              value={data.outlineStyle ?? (data.colorKey ? "solid" : "dashed")}
              onChange={(outlineStyle) => set({ outlineStyle })}
            />
          </div>
        </div>
        {(data.outlineColor || data.outlineStyle) && (
          <button
            type="button"
            className="self-start text-[11px] font-normal text-blue-600 hover:underline dark:text-blue-400"
            onClick={() => set({ outlineColor: undefined, outlineStyle: undefined })}
          >
            Reset outline
          </button>
        )}
      </div>
      <div className={FIELD_LABEL}>
        Rotate
        <div className="flex gap-1.5">
          <button type="button" className={ACTION_BUTTON} onClick={() => rotateNodes(ids, -90)}>
            ↺ Left
          </button>
          <button type="button" className={ACTION_BUTTON} onClick={() => rotateNodes(ids, 90)}>
            ↻ Right
          </button>
        </div>
        <span className="text-[11px] font-normal text-zinc-400">A quarter turn: the box swaps width and height; the name stays upright.</span>
      </div>
    </>
  );
}

function ColorSwatches({
  legend,
  activeKey,
  onPick,
}: {
  legend: LegendEntry[];
  activeKey?: string;
  onPick: (key: BlockColorKey) => void;
}) {
  if (!legend.length) {
    return <p className="text-[11px] font-normal text-zinc-400">Add a legend entry below to color items.</p>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {legend.map((entry) => (
        <button
          type="button"
          key={entry.key}
          title={entry.label || "Unnamed category"}
          aria-label={entry.label || "Unnamed category"}
          aria-pressed={activeKey === entry.key}
          onClick={() => onPick(entry.key)}
          className={`h-7 min-h-0 w-7 rounded-md border border-black/15 transition-transform hover:scale-110 dark:border-white/15 ${
            activeKey === entry.key ? "ring-2 ring-blue-500 ring-offset-2 ring-offset-white dark:ring-offset-zinc-950" : ""
          }`}
          style={{ backgroundColor: entry.color }}
        />
      ))}
    </div>
  );
}

type IconValue = BlockNodeData["icon"];

/**
 * The icons for a component: "None", the built-in set, then the diagram's own (added here from a picture, kept in the
 * file). Picking one sets it; "Add your own…" reads pictures and picks the last one added.
 */
function IconPicker({
  value,
  mixed = false,
  onPick,
}: {
  value?: IconValue;
  /** Several components with different icons: none is shown as chosen. */
  mixed?: boolean;
  onPick: (icon: IconValue) => void;
}) {
  const custom = useDiagramStore((state) => state.diagram.icons);
  const addCustomIcon = useDiagramStore((state) => state.addCustomIcon);
  const removeCustomIcon = useDiagramStore((state) => state.removeCustomIcon);
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const chosenCustom = !mixed && isCustomIconKey(value) ? custom?.find((icon) => icon.key === value) : undefined;
  const option = (active: boolean) =>
    `flex h-8 min-h-0 w-8 items-center justify-center rounded-md border transition-colors ${
      active
        ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
        : "border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
    }`;

  async function addFiles(files: FileList | null) {
    setError(null);
    let last: IconValue;
    for (const file of [...(files ?? [])]) {
      try {
        const key = addCustomIcon(iconNameFromFile(file.name), await iconFromFile(file));
        if (!key) {
          setError(`A diagram can hold ${MAX_CUSTOM_ICONS} icons of its own. Remove one to add another.`);
          break;
        }
        last = key;
      } catch (problem) {
        setError(`${file.name}: ${problem instanceof Error ? problem.message : "that picture couldn't be used."}`);
      }
    }
    if (last) onPick(last);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div role="radiogroup" aria-label="Icon" className="flex flex-wrap gap-1.5">
        <button type="button" role="radio" aria-checked={!mixed && !value} title="No icon" aria-label="No icon" className={option(!mixed && !value)} onClick={() => onPick(undefined)}>
          <Icon name="x" className="h-3.5 w-3.5" />
        </button>
        {COMPONENT_ICONS.map((icon) => (
          <button
            key={icon.key}
            type="button"
            role="radio"
            aria-checked={!mixed && value === icon.key}
            title={icon.label}
            aria-label={icon.label}
            className={option(!mixed && value === icon.key)}
            onClick={() => onPick(icon.key)}
          >
            <ComponentIcon path={icon.path} />
          </button>
        ))}
        {custom?.map((icon) => (
          <button
            key={icon.key}
            type="button"
            role="radio"
            aria-checked={!mixed && value === icon.key}
            title={`${icon.label} (this diagram's own)`}
            aria-label={icon.label}
            className={`${option(!mixed && value === icon.key)} !bg-white dark:!bg-zinc-100`}
            onClick={() => onPick(icon.key)}
          >
            {/* A data address, so there is nothing for the framework's image loader to optimise. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={icon.image} alt="" className="h-5 w-5 object-contain" />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-normal">
        <button type="button" className="text-blue-600 hover:underline dark:text-blue-400" onClick={() => fileInput.current?.click()}>
          Add your own…
        </button>
        {chosenCustom && (
          <button
            type="button"
            className="text-zinc-500 hover:text-red-600 hover:underline"
            title="Remove this icon from the diagram, and from every component showing it"
            onClick={() => removeCustomIcon(chosenCustom.key)}
          >
            Remove “{chosenCustom.label}” from the diagram
          </button>
        )}
        <input
          ref={fileInput}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          className="hidden"
          onChange={(event) => {
            void addFiles(event.target.files);
            event.target.value = "";
          }}
        />
      </div>
      <span className="text-[11px] font-normal text-zinc-400">
        PNG, JPEG, WebP or SVG, such as your cloud provider&apos;s icons. They&apos;re kept small, in the diagram&apos;s file.
      </span>
      {error && <span className="text-[11px] font-normal text-red-600 dark:text-red-400">{error}</span>}
    </div>
  );
}

/**
 * Notes, with one-click starters for the kinds of note architects keep. The box grows with the text, and the
 * note badge on the canvas opens it (see NotesMarker).
 */
/** Under the link field: an Open link when it's a web address, or why it isn't one. */
function LinkHint({ value }: { value: string | undefined }) {
  if (!value?.trim()) return null;
  const href = safeWebAddress(value);
  if (!href) return <span className="text-xs font-normal text-amber-700 dark:text-amber-400">Use a full web address starting with https://</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs font-normal text-blue-600 hover:underline dark:text-blue-400">
      Open the link<span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function NotesField({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (notes: string) => void }) {
  function addLine(kind: NoteKind) {
    const next = `${value.trimEnd()}${value.trim() ? "\n" : ""}${kind}: `;
    onChange(next);
    const field = document.getElementById(NOTES_FIELD_ID) as HTMLTextAreaElement | null;
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(next.length, next.length);
    });
  }

  return (
    <div className={FIELD_LABEL}>
      <label htmlFor={NOTES_FIELD_ID}>Notes</label>
      <textarea
        id={NOTES_FIELD_ID}
        rows={3}
        placeholder={placeholder}
        className={`${FIELD} field-sizing-content max-h-80 min-h-20 resize-y`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <div className="flex flex-wrap gap-1" role="group" aria-label="Start a note">
        {NOTE_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            title={`Add a line starting "${kind}:"`}
            onClick={() => addLine(kind)}
            className="rounded-full border border-zinc-300 px-2 py-0.5 text-[11px] font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            + {kind}
          </button>
        ))}
      </div>
      <span className="text-[11px] font-normal text-zinc-400">
        A note badge shows on the box. Hover it to read the notes; click it to come back here.
      </span>
    </div>
  );
}

/** The connections touching one component or container, plus a picker to add another without dragging. */
function ConnectionsSection({ nodeId }: { nodeId: string }) {
  const section = useDiagramStore((state) => getActiveSection(state.diagram));
  const addConnection = useDiagramStore((state) => state.addConnection);
  const setSelectedEdge = useDiagramStore((state) => state.setSelectedEdge);

  const labelOf = (id: string) => section.nodes.find((node) => node.id === id)?.data.label ?? "?";
  const mine = (section.edges ?? []).filter((edge) => edge.source === nodeId || edge.target === nodeId);
  const others = section.nodes.filter((node) => node.id !== nodeId);
  const components = others.filter((node) => node.type === "block");
  const containers = others.filter((node) => node.type === "container");

  function connectTo(targetId: string) {
    if (!targetId) return;
    addConnection({ source: nodeId, target: targetId, ...suggestConnectionSides(section.nodes, nodeId, targetId) });
  }

  return (
    <div className={FIELD_LABEL}>
      Connections
      {mine.length > 0 && (
        <ul className="flex flex-col gap-1">
          {mine.map((edge) => {
            const outgoing = edge.source === nodeId;
            const caption = connectionCaption(edge);
            return (
              <li key={edge.id}>
                <button
                  type="button"
                  onClick={() => setSelectedEdge(edge.id)}
                  className="flex w-full items-baseline gap-1.5 rounded-md border border-zinc-200 px-2 py-1.5 text-left text-xs font-normal hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
                >
                  <span aria-hidden>{edge.direction === "both" ? "↔" : edge.direction === "none" ? "—" : outgoing ? "→" : "←"}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{labelOf(outgoing ? edge.target : edge.source)}</span>
                  {caption && <span className="shrink-0 text-zinc-500">{caption}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <select
        aria-label="Connect to another component or container"
        className={FIELD}
        value=""
        disabled={!others.length}
        onChange={(event) => connectTo(event.target.value)}
      >
        <option value="">{others.length ? "Connect to…" : "Add another box to connect"}</option>
        {[
          { label: "Components", nodes: components },
          { label: "Containers", nodes: containers },
        ].map(
          (group) =>
            group.nodes.length > 0 && (
              <optgroup key={group.label} label={group.label}>
                {group.nodes.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.data.label}
                  </option>
                ))}
              </optgroup>
            ),
        )}
      </select>
      <span className="text-[11px] font-normal text-zinc-400">
        Or drag from a dot on the edge of this box to another one.
      </span>
    </div>
  );
}

/** On an L1 component: what it's made of (L2), and the way in. */
function InternalDesignSection({ nodeId, count }: { nodeId: string; count: number }) {
  const openDetail = useDiagramStore((state) => state.openDetail);
  return (
    <div className={FIELD_LABEL}>
      Internal design (L2)
      <span className="text-[11px] font-normal text-zinc-400">
        {count
          ? `${count} item${count === 1 ? "" : "s"} inside.`
          : "Break this component down into what it's made of, on a canvas of its own."}
      </span>
      <button
        type="button"
        title="Ctrl/⌘ + Enter. Esc comes back."
        className={`${ACTION_BUTTON} inline-flex items-center gap-1.5 self-start`}
        onClick={() => openDetail(nodeId)}
      >
        <Icon name="layers" className="h-3.5 w-3.5" />
        {count ? "Open internal design" : "Design its internals"}
      </button>
    </div>
  );
}

/** Inside an internal design: the component it belongs to, and how that component connects at L1. */
function ParentContext({ parent, design }: { parent: NonNullable<ActiveView["parent"]>; design: DiagramNode[] }) {
  const closeDetail = useDiagramStore((state) => state.closeDetail);
  const { section, component } = parent;
  const neighbours = l1Neighbours(section, component, design);
  const missing = neighbours.filter((row) => !row.present).length;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-blue-200 bg-blue-50/60 p-3 text-xs text-zinc-600 dark:border-blue-900 dark:bg-blue-950/40 dark:text-zinc-300">
      <p>
        Inside <span className="font-semibold text-zinc-900 dark:text-zinc-100">{component.data.label}</span>
        {component.data.technology ? <span className="text-zinc-500"> [{component.data.technology}]</span> : null}, on{" "}
        <span className="font-medium">{section.name}</span>.
      </p>
      {component.data.description && <p className="text-zinc-500">{component.data.description}</p>}
      <div className="flex flex-col gap-1">
        <span className="font-medium text-zinc-700 dark:text-zinc-200">Its connections at L1</span>
        {neighbours.length ? (
          <ul className="flex flex-col gap-0.5">
            {neighbours.flatMap(({ node, edges, present }) =>
              edges.map((edge) => {
                const outgoing = edge.source === component.id;
                const caption = connectionCaption(edge);
                return (
                  <li key={edge.id}>
                    <button
                      type="button"
                      title={`Go to ${node.data.label} on ${section.name}`}
                      onClick={() => goTo({ sectionId: section.id, kind: "node", id: node.id })}
                      className="flex w-full items-baseline gap-1.5 rounded px-1 py-0.5 text-left hover:bg-blue-100/70 dark:hover:bg-blue-900/40"
                    >
                      <span aria-hidden>{edge.direction === "both" ? "↔" : edge.direction === "none" ? "—" : outgoing ? "→" : "←"}</span>
                      {/* The name matters more than the caption, so the caption gives way first. */}
                      <span className="min-w-0 max-w-[60%] shrink-0 truncate font-medium">{node.data.label}</span>
                      <span className="min-w-0 flex-1 truncate text-right text-zinc-500" title={caption || undefined}>
                        {caption}
                      </span>
                      <span
                        className={present ? "text-emerald-600 dark:text-emerald-400" : "text-zinc-400"}
                        title={present ? "Drawn in this design" : "Not drawn in this design yet"}
                      >
                        {present ? "✓" : "○"}
                        <span className="sr-only">{present ? " (drawn here)" : " (not drawn here yet)"}</span>
                      </span>
                    </button>
                  </li>
                );
              }),
            )}
          </ul>
        ) : (
          <span className="text-zinc-400">None yet.</span>
        )}
      </div>
      {missing > 0 && (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            className={`${ACTION_BUTTON} self-start bg-white dark:bg-zinc-950`}
            title="Draw what this component talks to at L1, so you can connect the inside to it"
            onClick={addL1ContextAndShow}
          >
            Add {missing} L1 neighbour{missing === 1 ? "" : "s"} as context
          </button>
          <span className="text-[11px] text-zinc-500">
            They go in a dashed &ldquo;Connected at L1&rdquo; container. ✓ marks the ones already drawn here.
          </span>
        </div>
      )}
      <button type="button" className={`${ACTION_BUTTON} self-start bg-white dark:bg-zinc-950`} onClick={closeDetail}>
        Back to {section.name}
      </button>
    </div>
  );
}

/** L0 at a glance: what's on this canvas, by category. Clicking a category selects everything in it. */
function LandscapeOverview() {
  const view = useDiagramStore((state) => getActiveSection(state.diagram));
  const legend = useDiagramStore((state) => state.diagram.legend);
  const setSelection = useDiagramStore((state) => state.setSelection);
  const summary = landscapeSummary(view, legend);
  if (!summary.containers && !summary.components) return null;
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

  return (
    <div className={FIELD_LABEL}>
      <span>
        On this canvas
        <span className="block font-normal text-zinc-500">
          {plural(summary.containers, "container")} · {plural(summary.components, "component")} ·{" "}
          {plural(summary.connections, "connection")}
        </span>
      </span>
      <ul className="flex flex-col gap-0.5">
        {summary.categories.map((category) => (
          <li key={category.key ?? "none"}>
            <button
              type="button"
              title={`Select the ${plural(category.ids.length, "item")} in ${category.label}`}
              onClick={() => {
                setSelection(category.ids);
                focusNodes(category.ids);
              }}
              className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs font-normal hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <span
                aria-hidden
                className={`h-3 w-3 shrink-0 rounded-sm border ${category.color ? "border-black/15 dark:border-white/15" : "border-dashed border-zinc-400"}`}
                style={category.color ? { backgroundColor: category.color } : undefined}
              />
              <span className="min-w-0 flex-1 truncate">{category.label}</span>
              <span className="font-mono text-zinc-500">{category.ids.length}</span>
            </button>
          </li>
        ))}
      </ul>
      <span className="text-[11px] font-normal text-zinc-400">Click a category to select and zoom to everything in it, then recolour or line them up together.</span>
    </div>
  );
}

const DIRECTION_OPTIONS: { value: ConnectionDirection; label: string }[] = [
  { value: "forward", label: "One way" },
  { value: "both", label: "Both ways" },
  { value: "none", label: "No arrow" },
];

const SHAPE_OPTIONS: { value: ConnectionShape; label: string; icon: string }[] = [
  { value: "step", label: "Right angles", icon: "M4 18h7V6h9" },
  { value: "curved", label: "Curved", icon: "M4 18C12 18 12 6 20 6" },
  { value: "straight", label: "Straight", icon: "M4 18 20 6" },
];

const SIDE_OPTIONS: { value: "auto" | "fixed"; label: string }[] = [
  { value: "auto", label: "Follow components" },
  { value: "fixed", label: "Stay put" },
];

const LINE_OPTIONS: { value: ConnectionLineStyle; label: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
];
const WEIGHT_OPTIONS: { value: ConnectionWeight | "normal"; label: string }[] = [
  { value: "thin", label: "Thin" },
  { value: "normal", label: "Normal" },
  { value: "thick", label: "Thick" },
  { value: "heavy", label: "Heavy" },
];
const ARROWHEAD_OPTIONS: { value: ConnectionArrowhead; label: string }[] = [
  { value: "filled", label: "Filled" },
  { value: "open", label: "Open" },
];
/** A line's default colour in each theme (`toFlowEdges`), shown on the picker until one is chosen. */
const DEFAULT_LINE_COLOR = { light: "#52525b", dark: "#a1a1aa" };

function ConnectionPanel({ edge, action }: { edge: DiagramEdge; action?: ReactNode }) {
  const section = useDiagramStore((state) => getActiveSection(state.diagram));
  const updateConnection = useDiagramStore((state) => state.updateConnection);
  const updateConnections = useDiagramStore((state) => state.updateConnections);
  const reverseConnection = useDiagramStore((state) => state.reverseConnection);
  const together = useDiagramStore((state) => selectedEdgeIdsOf(state).length);
  const { resolvedTheme } = useTheme();
  /** How a line looks (arrows, route, line, colour, weight) goes to every selected line; what it says is this one's. */
  const restyle = (patch: ConnectionPatch) =>
    together > 1 ? updateConnections(selectedEdgeIdsOf(useDiagramStore.getState()), patch) : updateConnection(edge.id, patch);
  const deleteConnections = useDiagramStore((state) => state.deleteConnections);
  const setSelection = useDiagramStore((state) => state.setSelection);
  const setNumberConnections = useDiagramStore((state) => state.setNumberConnections);
  const diagram = useDiagramStore((state) => state.diagram);
  const numbered = diagram.numberConnections === true;
  const suggestions = connectionSuggestions(diagram);
  const otherLabels = suggestions.labels.filter((value) => value !== edge.label);
  const suggestAsync = isAsyncProtocol(edge.protocol) && (edge.style ?? "solid") === "solid";
  const chips = protocolChips(diagram, edge.protocol);

  const end = (id: string) => (
    <button
      type="button"
      className="font-medium text-blue-600 hover:underline dark:text-blue-400"
      onClick={() => setSelection([id])}
    >
      {section.nodes.find((node) => node.id === id)?.data.label ?? "?"}
    </button>
  );

  return (
    <div className={PANEL}>
      <PanelTitle action={action}>Connection</PanelTitle>
      <p className="-mt-3 text-xs text-zinc-500">
        {end(edge.source)} → {end(edge.target)}
        <span className="hidden text-zinc-400 pointer-fine:inline"> · double-click the line to type on it</span>
      </p>
      {together > 1 && (
        <p className="rounded-md bg-blue-50 px-2.5 py-2 text-xs text-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
          {together} lines selected: drag one to move them all, or press Delete to remove them. Arrows, route, sides, line,
          colour and thickness change all {together}; the text is this line&apos;s. Shift-click a line to add it or take it out.
        </p>
      )}

      <label className={FIELD_LABEL}>
        What flows
        <input
          className={FIELD}
          placeholder="e.g. Orders, customer data"
          list="connection-label-suggestions"
          value={edge.label ?? ""}
          onChange={(event) => updateConnection(edge.id, { label: event.target.value })}
        />
        <datalist id="connection-label-suggestions">
          {otherLabels.map((value) => (
            <option key={value} value={value} />
          ))}
        </datalist>
      </label>
      <label className={FIELD_LABEL}>
        Step number
        <input
          type="number"
          min={1}
          max={9999}
          step={1}
          className={FIELD}
          placeholder="e.g. 1"
          value={edge.step ?? ""}
          onChange={(event) => {
            const value = Math.floor(Number(event.target.value));
            updateConnection(edge.id, { step: event.target.value !== "" && value >= 1 && value <= 9999 ? value : undefined });
          }}
        />
        <span className="text-[11px] font-normal text-zinc-400">
          Where this comes in the flow. Number them all at once with &quot;Number in flow order&quot; (select nothing to find it).
        </span>
      </label>
      {!numbered && edge.step !== undefined && (
        <button type="button" className={`${ACTION_BUTTON} self-start`} onClick={() => setNumberConnections(true)}>
          Show step numbers on the diagram
        </button>
      )}
      <label className={FIELD_LABEL}>
        Protocol or technology
        <input
          className={FIELD}
          placeholder="e.g. REST, gRPC, Kafka, SFTP"
          list="connection-protocol-suggestions"
          value={edge.protocol ?? ""}
          onChange={(event) => updateConnection(edge.id, { protocol: event.target.value })}
        />
        <datalist id="connection-protocol-suggestions">
          {suggestions.protocols.map((value) => (
            <option key={value} value={value} />
          ))}
        </datalist>
        {/* One tap for the usual ones: the browser's suggestion list is easy to miss, and awkward on touch. */}
        <div className="flex flex-wrap gap-1" role="group" aria-label="Pick a protocol">
          {chips.map((value) => (
            <button
              key={value}
              type="button"
              title={`Set the protocol to ${value}`}
              onClick={() => updateConnection(edge.id, { protocol: value }, { ownStep: true })}
              className="rounded-full border border-zinc-300 px-2 py-0.5 text-[11px] font-medium text-zinc-600 transition-colors hover:bg-zinc-100 pointer-coarse:px-3 pointer-coarse:py-1.5 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {value}
            </button>
          ))}
        </div>
        {suggestAsync && (
          <span className="flex flex-wrap items-center gap-1.5 text-[11px] font-normal text-zinc-500">
            {edge.protocol?.trim()} is usually asynchronous.
            <button
              type="button"
              className="font-medium text-blue-600 hover:underline dark:text-blue-400"
              onClick={() => updateConnection(edge.id, { style: "dashed" }, { ownStep: true })}
            >
              Use a dashed line
            </button>
          </span>
        )}
      </label>
      <label className={FIELD_LABEL}>
        Description
        <textarea
          rows={3}
          className={`${FIELD} resize-y`}
          placeholder="Frequency, volume, security, failure handling"
          value={edge.description ?? ""}
          onChange={(event) => updateConnection(edge.id, { description: event.target.value })}
        />
      </label>

      <div className={FIELD_LABEL}>
        Arrows
        <Segmented
          label="Arrows"
          options={DIRECTION_OPTIONS}
          value={edge.direction ?? "forward"}
          onChange={(direction) => restyle({ direction, startMark: undefined, endMark: undefined })}
        />
      </div>
      <div className={FIELD_LABEL}>
        Route
        <Segmented
          label="Route"
          options={SHAPE_OPTIONS}
          value={edge.shape ?? "step"}
          onChange={(shape) => restyle({ shape })}
        />
        <span className="text-[11px] font-normal text-zinc-400">
          Drag the line or its caption to move them, or an end dot onto another box; right-click for more.
          Double-click a blue handle to put the line back.
        </span>
        {(edge.bend || edge.runs || edge.endRuns || edge.labelOffset) && (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={ACTION_BUTTON} onClick={() => updateConnection(edge.id, { bend: undefined, runs: undefined, endRuns: undefined, runsShape: undefined, labelOffset: undefined })}>
              Reset line
            </button>
          </div>
        )}
      </div>
      <div className={FIELD_LABEL}>
        Sides
        <Segmented
          label="Sides"
          options={SIDE_OPTIONS}
          value={edge.autoSides ? "auto" : "fixed"}
          onChange={(sides) =>
            updateConnection(
              edge.id,
              sides === "auto"
                ? { autoSides: true, ...suggestConnectionSides(section.nodes, edge.source, edge.target) }
                : { autoSides: undefined },
            )
          }
        />
        <span className="text-[11px] font-normal text-zinc-400">
          {edge.autoSides
            ? "The ends move to the sides that face each other as you move the components."
            : "The ends stay on the sides they're on. Drag an end onto the facing side to make it follow again."}
        </span>
      </div>
      <div className={FIELD_LABEL}>
        Line
        <Segmented
          label="Line"
          options={LINE_OPTIONS}
          value={edge.style ?? "solid"}
          onChange={(style) => restyle({ style })}
        />
        <span className="text-[11px] font-normal text-zinc-400">Dashed is the usual way to show asynchronous calls.</span>
      </div>
      <div className={FIELD_LABEL}>
        Colour and thickness
        <div className="flex items-center gap-2">
          <ColorPicker
            size="md"
            label="Line colour"
            value={edge.color ?? (resolvedTheme === "dark" ? DEFAULT_LINE_COLOR.dark : DEFAULT_LINE_COLOR.light)}
            onChange={(color) => restyle({ color })}
          />
          <div className="flex-1">
            <Segmented
              label="Line thickness"
              options={WEIGHT_OPTIONS}
              value={edge.weight ?? "normal"}
              onChange={(weight) => restyle({ weight: weight === "normal" ? undefined : weight })}
            />
          </div>
        </div>
        {edge.color && (
          <button
            type="button"
            className="self-start text-[11px] font-normal text-blue-600 hover:underline dark:text-blue-400"
            onClick={() => restyle({ color: undefined })}
          >
            Reset to default colour
          </button>
        )}
      </div>
      {(edge.direction ?? "forward") !== "none" && (
        <div className={FIELD_LABEL}>
          Arrowheads
          <Segmented
            label="Arrowheads"
            options={ARROWHEAD_OPTIONS}
            value={edge.arrowhead ?? "filled"}
            onChange={(arrowhead) => restyle({ arrowhead: arrowhead === "filled" ? undefined : arrowhead, startMark: undefined, endMark: undefined })}
          />
        </div>
      )}
      <div className={FIELD_LABEL}>
        Line ends
        <div className="grid grid-cols-2 gap-2">
          {(["start", "end"] as const).map((which) => (
            <label key={which} className="flex flex-col gap-1 text-[11px] font-normal text-zinc-500">
              {which === "start" ? "Start" : "End"}
              <select
                className={FIELD}
                aria-label={which === "start" ? "Mark at the start" : "Mark at the end"}
                value={lineEnds(edge)[which]}
                onChange={(event) => restyle(withLineEnd(edge, which, event.target.value as LineEndMark))}
              >
                {(["Arrows", "UML", "Crow's foot"] as const).map((group) => (
                  <optgroup key={group} label={group}>
                    {LINE_ENDS.filter((info) => info.group === group).map((info) => (
                      <option key={info.mark} value={info.mark}>
                        {info.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          ))}
        </div>
        <span className="text-[11px] font-normal text-zinc-400">Crow&apos;s foot ends are for data models: the start is the table the line leaves, the end the one it reaches.</span>
      </div>

      <CommentsSection targetId={edge.id} />

      <div className="flex gap-2">
        <button type="button" className={ACTION_BUTTON} onClick={() => reverseConnection(edge.id)}>
          Reverse direction
        </button>
        <button type="button" onClick={() => deleteConnections([edge.id])} className={DELETE_BUTTON}>
          <Icon name="trash" className="h-3.5 w-3.5" />
          Delete
        </button>
      </div>
    </div>
  );
}

/** The value every item shares, or undefined when they differ ("mixed"). */
function shared<T>(values: T[]): { same: boolean; value: T | undefined } {
  const same = values.every((value) => value === values[0]);
  return { same, value: same ? values[0] : undefined };
}

/**
 * Technology, owner, shape and icon for several components at once, as Visio's Shape Data does for a selection: a
 * field shows the value they share, or "Mixed"; anything set goes to every selected component.
 */
function ComponentsFields({ ids, components }: { ids: string[]; components: DiagramNode[] }) {
  const updateComponents = useDiagramStore((state) => state.updateComponents);
  const blocks = components.flatMap((node) => (node.data.kind === "block" ? [node.data] : []));
  const technology = shared(blocks.map((data) => data.technology ?? ""));
  const owner = shared(blocks.map((data) => data.owner ?? ""));
  const shape = shared(blocks.map((data) => data.shape ?? "process"));
  const icon = shared(blocks.map((data) => data.icon));
  const mixed = (field: string) => `Mixed: type to set the ${field} of all ${blocks.length}`;

  return (
    <>
      <p className="-mb-2 text-xs font-medium text-zinc-500">{blocks.length} components</p>
      <label className={FIELD_LABEL}>
        Technology
        <input
          className={FIELD}
          placeholder={technology.same ? "e.g. Java / Spring Boot, Kafka" : mixed("technology")}
          value={technology.value ?? ""}
          onChange={(event) => updateComponents(ids, { technology: event.target.value })}
        />
      </label>
      <label className={FIELD_LABEL}>
        Owner
        <input
          className={FIELD}
          placeholder={owner.same ? "Team, vendor or contact" : mixed("owner")}
          value={owner.value ?? ""}
          onChange={(event) => updateComponents(ids, { owner: event.target.value })}
        />
      </label>
      <div className={FIELD_LABEL}>
        Shape{!shape.same && <span className="font-normal text-zinc-400"> · mixed</span>}
        <div role="radiogroup" aria-label="Shape of all" className="grid grid-cols-8 gap-0.5 rounded-md border border-zinc-300 p-0.5 dark:border-zinc-700">
          {ALL_SHAPES.map((info) => {
            const active = shape.value === info.shape;
            return (
              <button
                key={info.shape}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={info.label}
                title={`${info.label}: ${info.hint}`}
                onClick={() => updateComponents(ids, { shape: info.shape })}
                className={`flex items-center justify-center rounded py-1 ${
                  active ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                }`}
              >
                <ShapeIcon info={info} className="h-4 w-6" />
              </button>
            );
          })}
        </div>
      </div>
      <div className={FIELD_LABEL}>
        Icon{!icon.same && <span className="font-normal text-zinc-400"> · mixed</span>}
        <IconPicker key={ids.join(",")} value={icon.value} mixed={!icon.same} onPick={(value) => updateComponents(ids, { icon: value })} />
      </div>
      {blocks[0] && <BlockStyleControls ids={components.filter((node) => node.data.kind === "block").map((node) => node.id)} data={blocks[0]} fill="#ffffff" />}
    </>
  );
}

function MultiSelectionPanel({ ids, action }: { ids: string[]; action?: ReactNode }) {
  const legend = useDiagramStore((state) => state.diagram.legend);
  const arrangeSelection = useDiagramStore((state) => state.arrangeSelection);
  const updateNodesColor = useDiagramStore((state) => state.updateNodesColor);
  const duplicateSelection = useDiagramStore((state) => state.duplicateSelection);
  const groupNodes = useDiagramStore((state) => state.groupNodes);
  const tidySelection = useDiagramStore((state) => state.tidySelection);
  const nodes = useDiagramStore((state) => getActiveSection(state.diagram).nodes);
  const selected = nodes.filter((node) => ids.includes(node.id));
  const canGroup = selected.some((node) => node.type !== "text");
  const canUngroup = selected.some((node) => node.type === "container" || node.parentId);

  return (
    <div className={PANEL}>
      <PanelTitle action={action}>{ids.length} items selected</PanelTitle>
      {ARRANGE_GROUPS.map((group) => (
        <div key={group.title} className={FIELD_LABEL}>
          {group.title}
          <div className="flex flex-wrap gap-1">
            {group.ops.map(({ op, label, icon }) => (
              <button
                key={op}
                type="button"
                title={label}
                aria-label={label}
                onClick={() => arrangeSelection(op)}
                className="rounded-md border border-zinc-300 p-1.5 text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d={icon} />
                </svg>
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className={FIELD_LABEL}>
        Color all
        <ColorSwatches legend={legend} onPick={(key) => updateNodesColor(ids, key)} />
      </div>
      {selected.filter((node) => node.type === "block").length > 1 && (
        <ComponentsFields ids={ids} components={selected.filter((node) => node.type === "block")} />
      )}
      <FieldsSection ids={ids} />
      <LayerPicker ids={ids} />
      <LockSwitch ids={ids} />
      <ShowOnTab ids={ids} />
      <div className={FIELD_LABEL}>
        Layout
        <div className="flex flex-wrap gap-1.5">
          {(["LR", "TB"] as const).map((direction) => (
            <button
              key={direction}
              type="button"
              className={ACTION_BUTTON}
              title="Lay out just these boxes again, following their connections, from where they are (one undo step)"
              onClick={() => !tidySelection(direction) && toast.info("Select boxes in the same container (or all outside containers) to tidy them")}
            >
              Tidy {direction === "LR" ? "left to right" : "top to bottom"}
            </button>
          ))}
        </div>
      </div>
      <div className={FIELD_LABEL}>
        Grouping
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className={ACTION_BUTTON}
            disabled={!canGroup}
            title="Put the selected components in a new container drawn around them (Ctrl/⌘+G)"
            onClick={() => groupNodes(ids)}
          >
            Group in container
          </button>
          {canUngroup && (
            <button
              type="button"
              className={ACTION_BUTTON}
              title="Remove the containers, keeping their components where they are (Ctrl/⌘+Shift+G)"
              onClick={() => ungroup(ids)}
            >
              Ungroup
            </button>
          )}
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" className={ACTION_BUTTON} onClick={duplicateSelection}>
          Duplicate
        </button>
        <button type="button" onClick={() => requestDelete(ids)} className={DELETE_BUTTON}>
          <Icon name="trash" className="h-3.5 w-3.5" />
          Delete all
        </button>
      </div>
    </div>
  );
}

/** `headerAction` goes at the end of the title line, whichever title is showing. */
export default function PropertiesPanel({ headerAction }: { headerAction?: ReactNode }) {
  const diagram = useDiagramStore((state) => state.diagram);
  const selectedNodeIds = useDiagramStore((state) => state.selectedNodeIds);
  const selectedEdgeId = useDiagramStore((state) => state.selectedEdgeId);
  const legend = useDiagramStore((state) => state.diagram.legend);
  const updateNodeLabel = useDiagramStore((state) => state.updateNodeLabel);
  const updateNodeColor = useDiagramStore((state) => state.updateNodeColor);
  const groupNodes = useDiagramStore((state) => state.groupNodes);
  const updateNodeDetails = useDiagramStore((state) => state.updateNodeDetails);
  const updateNodeIcon = useDiagramStore((state) => state.updateNodeIcon);
  const updateNodeShape = useDiagramStore((state) => state.updateNodeShape);
  const fitContainer = useDiagramStore((state) => state.fitContainer);
  const tidyContainer = useDiagramStore((state) => state.tidyContainer);
  const fitAllContainers = useDiagramStore((state) => state.fitAllContainers);
  const setSelection = useDiagramStore((state) => state.setSelection);
  const updateContainerStyle = useDiagramStore((state) => state.updateContainerStyle);
  const setShowTechnology = useDiagramStore((state) => state.setShowTechnology);
  const setNumberConnections = useDiagramStore((state) => state.setNumberConnections);
  const numberConnectionsInFlowOrder = useDiagramStore((state) => state.numberConnectionsInFlowOrder);
  const tidyDiagram = useDiagramStore((state) => state.tidyDiagram);
  const showTechnology = diagram.showTechnology !== false;
  const { fitView } = useReactFlow();

  /** Tidies, then shows the whole result: the boxes may have moved off screen. */
  const fitSoon = () => requestAnimationFrame(() => requestAnimationFrame(() => void fitView({ padding: 0.1, duration: 300 })));
  const thoroughBusy = useThoroughLayout((state) => state.busy);
  function tidyAndFit(direction: "LR" | "TB") {
    tidyDiagram(direction);
    fitSoon();
  }

  const section = getActiveSection(diagram);
  if (isSequenceSection(section)) return <SequencePanel headerAction={headerAction} />;

  const selectedEdge = selectedEdgeId ? section.edges?.find((edge) => edge.id === selectedEdgeId) : undefined;
  if (selectedEdge) return <ConnectionPanel edge={selectedEdge} action={headerAction} />;

  if (selectedNodeIds.length > 1) return <MultiSelectionPanel ids={selectedNodeIds} action={headerAction} />;

  const node = section.nodes.find((candidate) => candidate.id === selectedNodeIds[0]);

  if (!node) {
    const hasNested = section.nodes.some((candidate) => candidate.parentId);
    return (
      <div className={PANEL}>
        <PanelTitle action={headerAction}>{section.parent ? "Internal design" : "Diagram"}</PanelTitle>
        {section.parent && <ParentContext parent={section.parent} design={section.nodes} />}
        <LandscapeOverview />
        <label className="flex cursor-pointer items-center justify-between gap-3 text-sm text-zinc-700 dark:text-zinc-200">
          <span>
            Show technology
            <span className="block text-xs text-zinc-500">Under each component&apos;s name</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={showTechnology}
            onChange={(event) => setShowTechnology(event.target.checked)}
            className="peer sr-only"
          />
          <span
            aria-hidden
            className="relative h-5 w-9 shrink-0 rounded-full bg-zinc-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-zinc-900 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500/40 dark:bg-zinc-700 dark:peer-checked:bg-zinc-100 dark:after:bg-zinc-950"
          />
        </label>
        <SwitchRow
          title="Show step numbers"
          hint="1, 2, 3… on the connections"
          checked={diagram.numberConnections === true}
          onChange={setNumberConnections}
        />
        <div className={FIELD_LABEL}>
          Flow
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className={ACTION_BUTTON}
              disabled={!section.edges?.length}
              title="Number the connections in the order the flow reaches them, and show the numbers"
              onClick={numberConnectionsInFlowOrder}
            >
              Number in flow order
            </button>
            <button
              type="button"
              className={ACTION_BUTTON}
              disabled={!section.nodes.length}
              title="Lay everything out again in columns, following the connections (one undo step)"
              onClick={() => tidyAndFit("LR")}
            >
              Tidy left to right
            </button>
            <button
              type="button"
              className={ACTION_BUTTON}
              disabled={!section.nodes.length}
              title="Lay everything out again in rows, following the connections (one undo step)"
              onClick={() => tidyAndFit("TB")}
            >
              Tidy top to bottom
            </button>
            <button
              type="button"
              className={ACTION_BUTTON}
              disabled={!section.nodes.length || thoroughBusy}
              title="Lay everything out at once, across containers, with as few crossing lines as it can find (one undo step)"
              onClick={() => void layOutThoroughly("LR", fitSoon)}
            >
              {thoroughBusy ? "Laying out…" : "Thorough layout"}
            </button>
          </div>
          <span className="text-[11px] font-normal text-zinc-400">
            Tidy moves containers and components into neat columns and re-attaches connections to the sides that face each other. Thorough layout weighs every connection at once, for busy diagrams. Undo puts everything back.
          </span>
        </div>
        {hasNested && (
          <button
            type="button"
            className={`${ACTION_BUTTON} self-start`}
            title="Shrink or grow every container to wrap its components"
            onClick={fitAllContainers}
          >
            Fit all containers
          </button>
        )}
        <TabAltText />
        <CanvasViewSection />
        <LayersSection />
        <FieldsManager />
        <div className="flex gap-2.5 rounded-lg bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
          <Icon name="cursor" className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Select a container, component or connection to edit its details. Shift-click or drag a box to select several and line them up. Drag from a dot on a component to connect it to another.
          </p>
        </div>
      </div>
    );
  }

  if (node.data.kind === "text" && node.data.line) return <FreeLinePanel node={node} data={node.data} line={node.data.line} action={headerAction} />;
  if (node.data.kind === "text") return <TextPanel node={node} data={node.data} action={headerAction} />;

  const childCount = section.nodes.filter((candidate) => candidate.parentId === node.id).length;

  const parentContainer = node.parentId
    ? section.nodes.find((candidate) => candidate.id === node.parentId)
    : undefined;

  const showColor = node.type === "block" || node.type === "container";

  return (
    <div className={PANEL}>
      <PanelTitle action={headerAction}>{node.type === "container" ? "Container" : "Component"}</PanelTitle>
      {parentContainer && (
        <p className="-mt-3 text-xs text-zinc-500">
          In{" "}
          <button
            type="button"
            className="font-medium text-blue-600 hover:underline dark:text-blue-400"
            title="Select the container to resize or tidy it"
            onClick={() => setSelection([parentContainer.id])}
          >
            {parentContainer.data.label}
          </button>
        </p>
      )}

      <label className={FIELD_LABEL}>
        Label
        {node.type === "block" ? (
          // A component's name can take several lines: Shift+Enter starts one, as on the canvas.
          <textarea
            rows={1}
            className={`${FIELD} field-sizing-content max-h-40 resize-none`}
            value={node.data.label}
            onChange={(event) => updateNodeLabel(node.id, event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            onBlur={(event) => updateNodeLabel(node.id, tidyName(event.target.value) || defaultLabel(node.type))}
          />
        ) : (
          <input
            className={FIELD}
            value={node.data.label}
            onChange={(event) => updateNodeLabel(node.id, event.target.value)}
            // A blank name would leave an empty box and an empty row in the component list.
            onBlur={(event) => {
              if (!event.target.value.trim()) updateNodeLabel(node.id, defaultLabel(node.type));
            }}
          />
        )}
      </label>

      <GeometryFields node={node} parent={parentContainer} />
      <LockSwitch ids={[node.id]} />

      {showColor && (
        <div className={FIELD_LABEL}>
          Color
          <ColorSwatches
            legend={legend}
            activeKey={node.data.colorKey}
            onPick={(key) => updateNodeColor(node.id, key)}
          />
        </div>
      )}

      {node.data.kind === "block" && (
        <div className={FIELD_LABEL}>
          Shape
          <div role="radiogroup" aria-label="Shape" className="grid grid-cols-8 gap-0.5 rounded-md border border-zinc-300 p-0.5 dark:border-zinc-700">
            {ALL_SHAPES.map((info) => {
              const active = (node.data.kind === "block" ? (node.data.shape ?? "process") : "process") === info.shape;
              return (
                <button
                  key={info.shape}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={info.label}
                  title={`${info.label}: ${info.hint}`}
                  onClick={() => updateNodeShape(node.id, info.shape)}
                  className={`flex items-center justify-center rounded py-1 ${
                    active ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  }`}
                >
                  <ShapeIcon info={info} className="h-4 w-6" />
                </button>
              );
            })}
          </div>
          <span className="text-[11px] font-normal text-zinc-400">{shapeInfo(node.data.kind === "block" ? node.data.shape : undefined).hint}.</span>
        </div>
      )}

      {node.data.kind === "block" && (
        <BlockStyleControls ids={[node.id]} data={node.data} fill={legend.find((entry) => entry.key === node.data.colorKey)?.color ?? "#ffffff"} />
      )}

      {node.data.kind === "block" && (
        <div className={FIELD_LABEL}>
          Icon
          <IconPicker key={node.id} value={node.data.icon} onPick={(icon) => updateNodeIcon(node.id, icon)} />
        </div>
      )}

      {DETAIL_FIELDS.filter((field) => node.type === "block" || !field.blockOnly).map((field) => {
        if (field.key === "notes") {
          return (
            <NotesField
              key={field.key}
              value={node.data.notes ?? ""}
              placeholder={field.placeholder}
              onChange={(notes) => updateNodeDetails(node.id, { notes })}
            />
          );
        }
        const Input = field.multiline ? "textarea" : "input";
        return (
          <label key={field.key} className={FIELD_LABEL}>
            {field.label}
            <Input
              rows={field.multiline ? 3 : undefined}
              placeholder={field.placeholder}
              className={`${FIELD} resize-y`}
              value={node.data[field.key] ?? ""}
              onChange={(event) => updateNodeDetails(node.id, { [field.key]: event.target.value })}
            />
            {field.key === "link" && <LinkHint value={node.data.link} />}
          </label>
        );
      })}

      <FieldsSection ids={[node.id]} />
      <AltTextField node={node} />
      <LayerPicker ids={[node.id]} />
      {node.type === "block" && (
        <>
          <LinkedViews node={node} />
          <ShowOnTab ids={[node.id]} />
        </>
      )}

      <ConnectionsSection nodeId={node.id} />

      <CommentsSection targetId={node.id} />

      {node.data.kind === "block" && !section.parent && (
        <InternalDesignSection nodeId={node.id} count={node.data.detail?.nodes.length ?? 0} />
      )}

      {node.data.kind === "container" && (
        <ContainerStyleControls
          id={node.id}
          data={node.data}
          legend={legend}
          onChange={updateContainerStyle}
        />
      )}

      {node.type === "container" && (
        <div className={FIELD_LABEL}>
          Layout
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className={ACTION_BUTTON}
              disabled={!childCount}
              title="Arrange the components inside in a neat grid"
              onClick={() => tidyContainer(node.id)}
            >
              Tidy layout
            </button>
            <button
              type="button"
              className={ACTION_BUTTON}
              disabled={!childCount}
              title="Shrink or grow the container to wrap its components"
              onClick={() => fitContainer(node.id)}
            >
              Fit to contents
            </button>
            <button
              type="button"
              className={ACTION_BUTTON}
              disabled={!childCount}
              title={`Remove the container, keeping its ${childCount} component${childCount === 1 ? "" : "s"} where they are (Ctrl/⌘+Shift+G)`}
              onClick={() => ungroup([node.id])}
            >
              Ungroup
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {node.type === "block" && !parentContainer && (
          <button
            type="button"
            className={ACTION_BUTTON}
            title="Put this component in a new container drawn around it (Ctrl/⌘+G)"
            onClick={() => groupNodes([node.id])}
          >
            Group in container
          </button>
        )}
        <button type="button" onClick={() => requestDelete([node.id])} className={DELETE_BUTTON}>
          <Icon name="trash" className="h-3.5 w-3.5" />
          Delete {node.type === "container" ? "container" : "component"}
        </button>
      </div>
    </div>
  );
}
