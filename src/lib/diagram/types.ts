import type { Checkpoint } from "./persistence/checkpoints";
import type { ComponentIconKey } from "./features/componentIcons";
import type { CustomIconKey } from "./features/customIcons";

/** Key of a LegendEntry. Legends are user-defined, so any string is valid. */
export type BlockColorKey = string;

export interface LegendEntry {
  key: BlockColorKey;
  label: string;
  color: string;
}

export interface Position {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Free-text details an SA records against a node; all optional. */
export interface NodeDetails {
  technology?: string;
  owner?: string;
  description?: string;
  notes?: string;
  /** An http(s) address for the ticket, decision record or document this relates to. */
  link?: string;
  /**
   * Alt text: what the shape shows, for someone who can't see it (read out on the canvas by screen readers and put in
   * exports). Absent: its name and kind are read.
   */
  alt?: string;
  /** Values of the diagram's own fields (`Diagram.fields`), by field name, as Visio's Shape Data. */
  fields?: Record<string, string>;
}

export type HeaderPosition = "top" | "bottom" | "left" | "right";
/** Along the header: left/centre/right for top and bottom headers, top/middle/bottom for side headers. */
export type HeaderAlign = "start" | "center" | "end";
export type OutlineStyle = "solid" | "dashed";

/** How a container looks; every field is optional and falls back to the defaults. */
export interface ContainerStyle {
  /** Defaults to "top". */
  headerPosition?: HeaderPosition;
  /** Defaults to "start". */
  headerAlign?: HeaderAlign;
  /** Defaults to the category colour, or grey without one. */
  outlineColor?: string;
  /** Defaults to "solid". */
  outlineStyle?: OutlineStyle;
}

export interface ContainerNodeData extends NodeDetails, ContainerStyle {
  [key: string]: unknown;
  kind: "container";
  label: string;
  colorKey?: BlockColorKey;
}

/**
 * How a component is drawn, after the flowchart shapes draw.io offers: a box (the default), a pill for a start or
 * end, a diamond for a decision, a parallelogram for data in or out, a document with a wavy foot, a database
 * cylinder, and a subprocess (a box with double sides).
 */
export type FlowchartShape = "process" | "terminal" | "decision" | "data" | "document" | "database" | "subprocess";
/**
 * Visio's Basic Shapes, for drawing what isn't a flowchart step: an ellipse (or circle), triangle, hexagon, star, a
 * block arrow, a speech callout, a cloud and a note with a folded corner. They don't make a tab a flowchart.
 */
export type BasicShape = "ellipse" | "triangle" | "hexagon" | "star" | "arrow" | "callout" | "cloud" | "note";
export type BlockShape = FlowchartShape | BasicShape;
/** A drawn shape turned a quarter, half or three quarters clockwise (the box keeps its sides, so lines still join). */
export type ShapeRotation = 90 | 180 | 270;
/**
 * Where a component's name goes, as Visio's text block: inside the shape, in the middle, at a side or in a corner; or
 * outside it, beside one of its sides.
 */
export type LabelPlace =
  | "center"
  | "top"
  | "bottom"
  | "left"
  | "right"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "outside-top"
  | "outside-bottom"
  | "outside-left"
  | "outside-right";
/** How a component's text and outline look; absent fields are the usual look. */
export interface BlockTextStyle {
  /** Where the name goes; absent is the middle. */
  labelPlace?: LabelPlace;
  /** How far the name is moved from that place, in canvas pixels; set by dragging its yellow handle. */
  labelOffset?: Position;
  /** #rrggbb; absent picks black or white, whichever reads best on the fill. */
  textColor?: string;
  /** In px; absent is 12. */
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  /** #rrggbb; absent is a faint dark outline. */
  outlineColor?: string;
  /** Absent is solid (dashed when the component has no legend category). */
  outlineStyle?: OutlineStyle;
}

export interface BlockNodeData extends NodeDetails, BlockTextStyle {
  [key: string]: unknown;
  kind: "block";
  label: string;
  /**
   * Set when the component is shown in more than one view (tab or internal design): every copy has the same `ref`,
   * and its name, category, icon and details are kept the same everywhere (`syncLinkedComponents`).
   */
  ref?: string;
  /** Undefined when unassigned, e.g. after its legend entry was removed. */
  colorKey?: BlockColorKey;
  containerId: string | null;
  /** A built-in icon, or one of the diagram's own (`Diagram.icons`), shown beside the name; absent means none. */
  icon?: ComponentIconKey | CustomIconKey;
  /** Defaults to "process" (a box). */
  shape?: BlockShape;
  /** A drawn shape (not a box or pill) turned; the label stays upright. */
  rotation?: ShapeRotation;
  /** The component's internal design (L2). Absent until something is drawn in it. */
  detail?: ComponentDetail;
}

/**
 * What a component is made of (L2): its own containers, components and connections, drawn on a canvas
 * of their own. Kept inside the component so it travels with it. One level deep: the components in
 * here don't have internal designs of their own.
 */
export interface ComponentDetail {
  nodes: DiagramNode[];
  edges?: DiagramEdge[];
  /** Guides dragged from the rulers on this canvas. */
  guides?: CanvasGuides;
}

/**
 * Guide lines dragged out of the rulers (as in Visio): vertical ones at each `x`, horizontal at each `y`, in canvas
 * pixels. Boxes snap to them while dragged. Not drawn in exports.
 */
export interface CanvasGuides {
  x?: number[];
  y?: number[];
}

/**
 * A layer, as Visio's: a named set of shapes that can be hidden (from the canvas and image exports) or locked
 * together, e.g. Network, Security, Data. A shape is on one layer at most.
 */
export interface Layer {
  id: string;
  name: string;
  hidden?: true;
  locked?: true;
}

export type TextAlign = "left" | "center" | "right";

/**
 * A free text box: a heading, a caption or a note written straight on the canvas. Not a component, so it
 * has no connections, category or internal design. `label` holds the text, so search and compare read it.
 */
export interface TextNodeData extends NodeDetails {
  [key: string]: unknown;
  kind: "text";
  label: string;
  /** Text boxes have no category; present so every node's `colorKey` can be read. */
  colorKey?: undefined;
  /** In canvas pixels; defaults to 14. */
  fontSize?: number;
  /** Defaults to "left". */
  align?: TextAlign;
  bold?: boolean;
  /**
   * A legend box: under the text (its title) it lists the legend's categories, those used on this canvas or all of
   * them, with their colours, and keeps up as they change. Absent: a plain text box.
   */
  legend?: "used" | "all";
  /**
   * A free line (Visio's Line tool): drawn across the box from the `start` corner to the opposite one, joined to
   * nothing, for pointing at things, dividers and annotations. The text, if any, is its caption. Absent: a text box.
   */
  line?: FreeLine;
}

/** Which corner of its box a free line starts at; it ends at the opposite one. */
export type FreeLineStart = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface FreeLine {
  start: FreeLineStart;
  /** Absent: nothing at that end. */
  startMark?: LineEndMark;
  endMark?: LineEndMark;
  /** #rrggbb; absent is the theme's grey, as connections. */
  color?: string;
  weight?: ConnectionWeight;
  style?: ConnectionLineStyle;
}

export type DiagramNodeData = ContainerNodeData | BlockNodeData | TextNodeData;

export interface DiagramNode {
  id: string;
  type: "container" | "block" | "text";
  position: Position;
  size: Size;
  parentId?: string;
  data: DiagramNodeData;
  zIndex?: number;
  /** Can't be moved, resized, turned or deleted until unlocked (Visio's Protection); still selectable and editable. */
  locked?: true;
  /** The id of the layer (`Diagram.layers`) it's on; absent: on none, so always shown. */
  layer?: string;
}

/** Which side of a component a connection attaches to. */
export type ConnectionSide = "top" | "right" | "bottom" | "left";
/** Where the arrowheads go: at the target, at both ends, or nowhere. */
export type ConnectionDirection = "forward" | "both" | "none";
export type ConnectionLineStyle = "solid" | "dashed";
/** How the line runs: in right angles, as a curve, or straight from end to end. */
export type ConnectionShape = "step" | "curved" | "straight";
/** How thick a line is drawn; absent is the usual weight. */
export type ConnectionWeight = "thin" | "thick" | "heavy";
/** The arrowheads' look: filled (the default) or open, as in Visio's line ends. */
export type ConnectionArrowhead = "filled" | "open";
/**
 * What's drawn at one end of a line, as Visio's line ends: arrows (filled, open V, hollow triangle for UML
 * inheritance), diamonds (filled for composition, hollow for aggregation), a circle, and the crow's foot set for data
 * models: one, only one, zero or one, many, one or many, zero or many.
 */
export type LineEndMark =
  | "none"
  | "arrow"
  | "open"
  | "hollow"
  | "diamond"
  | "diamond-open"
  | "circle"
  | "one"
  | "only-one"
  | "zero-one"
  | "many"
  | "one-many"
  | "zero-many";

/** A line between two components: how they interact (L1). */
export interface DiagramEdge {
  id: string;
  /** Component ids in the same section. */
  source: string;
  target: string;
  sourceSide?: ConnectionSide;
  targetSide?: ConnectionSide;
  /**
   * The sides follow the components (Visio's dynamic glue): whenever either end moves, `sourceSide` and
   * `targetSide` are set again to the sides that face each other (`withAutoSides`). Absent: they stay where they are.
   */
  autoSides?: boolean;
  /** What flows, e.g. "Orders". */
  label?: string;
  /** How it flows, e.g. "REST", "Kafka". */
  protocol?: string;
  description?: string;
  /** Defaults to "forward". */
  direction?: ConnectionDirection;
  /** Defaults to "solid"; dashed is the usual convention for asynchronous calls. */
  style?: ConnectionLineStyle;
  /** Defaults to "step" (right angles). */
  shape?: ConnectionShape;
  /** The line's colour, #rrggbb, e.g. to tell flows apart; absent is the theme's grey. */
  color?: string;
  /** Absent is the usual weight. */
  weight?: ConnectionWeight;
  /** Absent is filled. */
  arrowhead?: ConnectionArrowhead;
  /**
   * The marks at the start (source) and end (target), when chosen one by one; they win over `direction` and
   * `arrowhead` at their end. Absent: the end follows `direction` and `arrowhead`.
   */
  startMark?: LineEndMark;
  endMark?: LineEndMark;
  /**
   * Where along its side each end joins, from 0 (left or top) to 1 (right or bottom); absent is the middle (and lines
   * side by side are spread apart). Set by dropping an end near a box's edge (Visio's glue to a point).
   */
  sourceAt?: number;
  targetAt?: number;
  /**
   * Where this connection comes in the flow (1, 2, 3…). Shown on the line while the diagram's
   * `numberConnections` is on; set by "Number in flow order" or typed in.
   */
  step?: number;
  /**
   * How far the middle of the line is moved from where it's drawn by default, in canvas pixels; set by
   * dragging the dot on a selected connection. Relative, so the line keeps its bend when components move.
   */
  bend?: Position;
  /**
   * How far each straight run of a right-angled line (or one routed around components) is moved from where it's
   * drawn by default, in canvas pixels, in order along the line: across the run, so a sideways run moves up or down.
   * The first and last runs, which leave and enter the boxes, have none. Set by dragging a run's handle; replaces
   * `bend` on the line (see `layout/runs.ts`).
   */
  runs?: number[];
  /**
   * How far the first and last runs are moved across themselves, in canvas pixels (as in Visio: dragged, a short
   * stub stays square to the box's side and the run moves off it). Relative, like `runs` (see `layout/runs.ts`).
   */
  endRuns?: [number, number];
  /**
   * The shape of line `runs` and `endRuns` were made for: each run in order, across (h) or up and down (v), e.g.
   * "hvh". When the line's shape changes (a box moved, the sides turned, it now goes around something) they no longer
   * fit, so they're not applied and the line is drawn as usual, as Visio drops manual routing it can't keep; back in
   * that shape, they apply again. Absent (older files): applied when their count fits.
   */
  runsShape?: string;
  /**
   * How far the caption is moved from where it's drawn by default (the middle of the line), in canvas pixels; set by
   * dragging the caption. Relative, so it moves with the line.
   */
  labelOffset?: Position;
}

/** Someone or something taking part in a sequence: a column with a lifeline. */
export interface SequenceParticipant {
  id: string;
  label: string;
  /** A box, or a stick figure for a person. Defaults to "participant". */
  shape?: "participant" | "actor";
  colorKey?: BlockColorKey;
  description?: string;
  /**
   * A component on an architecture tab that this participant stands for. While set, the participant takes that
   * component's name and colour (kept in step by the store); it's dropped if the component goes.
   */
  component?: { sectionId: string; id: string };
}

/** How a message is sent: a call (solid, filled arrow), asynchronous (solid, open arrow) or a reply (dashed). */
export type SequenceMessageKind = "call" | "async" | "reply";

/** Mermaid's frames around steps: repeated, alternatives, optional, in parallel, must-succeed, or a way out. */
export type SequenceBlockKind = "loop" | "alt" | "opt" | "par" | "critical" | "break";

/**
 * One step down a sequence: a message between participants (or to itself), a note over some of them, or the
 * start, divider or end of a frame around steps (Mermaid's `loop` … `else` … `end`). Frames are markers in the
 * list, as Mermaid writes them, so steps keep one order; `balanceSteps` repairs markers that don't pair up.
 */
export type SequenceStep =
  | {
      id: string;
      type: "message";
      from: string;
      /** The same as `from` for a call to itself. */
      to: string;
      label?: string;
      protocol?: string;
      /** Defaults to "call". */
      kind?: SequenceMessageKind;
      /** Starts an activation bar on the receiver (Mermaid's `->>+`). */
      activate?: boolean;
      /** Ends the sender's activation bar (Mermaid's `-->>-`). */
      deactivate?: boolean;
    }
  | {
      id: string;
      type: "note";
      /** One participant, or the first and last of a span. */
      over: string[];
      text: string;
    }
  | {
      id: string;
      type: "block";
      kind: SequenceBlockKind;
      /** The condition or description, e.g. "Every minute", "Payment approved". */
      label?: string;
    }
  | {
      /** The next part of the open frame: `else` in alt, `and` in par, `option` in critical. */
      id: string;
      type: "else";
      label?: string;
    }
  | { id: string; type: "end" };

export type SequenceMessage = Extract<SequenceStep, { type: "message" }>;
export type SequenceNote = Extract<SequenceStep, { type: "note" }>;
export type SequenceBlock = Extract<SequenceStep, { type: "block" }>;

/** A sequence diagram: participants left to right, and what happens between them top to bottom. */
export interface SequenceDiagram {
  participants: SequenceParticipant[];
  steps: SequenceStep[];
  /** Number the messages 1, 2, 3… Defaults to true. */
  numbered?: boolean;
}

export interface DiagramSection {
  id: string;
  name: string;
  /**
   * What the tab holds: containers, components and connections (the default), or a sequence diagram. A sequence
   * tab keeps `nodes` empty and its content in `sequence`.
   */
  kind?: "architecture" | "sequence";
  nodes: DiagramNode[];
  /** Connections between components. Absent in files made before connections existed. */
  edges?: DiagramEdge[];
  /** Set on sequence tabs. */
  sequence?: SequenceDiagram;
  /** Guides dragged from the rulers on this tab. */
  guides?: CanvasGuides;
  /** Alt text for the whole tab: what it shows, put in exports for screen readers. */
  alt?: string;
}

/** A reviewer's note on a component, container or connection. */
export interface ReviewComment {
  id: string;
  /** The id of what it is about: a node or a connection, on any tab or internal design. */
  targetId: string;
  /** The name typed when it was written; there are no accounts. */
  author: string;
  text: string;
  /** ISO time. */
  createdAt: string;
  resolved?: boolean;
}

/** A picture someone added as a component icon, kept in the file (see customIcons.ts). */
export interface CustomIcon {
  key: CustomIconKey;
  label: string;
  /** A small PNG as a data address. */
  image: string;
}

/** A logo and an accent colour for exports. */
export interface Branding {
  /** A small PNG, JPEG or WebP as a data address. */
  logo?: string;
  /** #rrggbb. */
  color?: string;
}

export interface Diagram {
  schemaVersion: 1;
  id: string;
  name: string;
  legend: LegendEntry[];
  sections: DiagramSection[];
  activeSectionId: string;
  /** A component in the active section whose internal design (L2) is open; absent at L1. */
  activeDetailId?: string;
  /** Show each component's technology under its label. Defaults to true. */
  showTechnology?: boolean;
  /** Show each connection's step number (see `DiagramEdge.step`) on the line. Defaults to false. */
  numberConnections?: boolean;
  /** Added to exports: a logo and an accent colour. */
  branding?: Branding;
  /** Icons added for this diagram, offered beside the built-in ones. */
  icons?: CustomIcon[];
  /** Review comments, newest last. */
  comments?: ReviewComment[];
  /** Layers shapes can be put on, in the order listed. */
  layers?: Layer[];
  /** The names of the diagram's own fields (Visio's Shape Data), in the order shown; values are on each shape. */
  fields?: string[];
  /** The team's architecture rules, checked by Check before you share. */
  rules?: ArchitectureRule[];
  /** Named snapshots of the diagram, oldest first (see checkpoints.ts). */
  checkpoints?: Checkpoint[];
  createdAt: string;
  updatedAt: string;
}

/** Which components a rule is about. `value` is a legend key, a container's name, a layer id or technology words. */
export interface RuleMatch {
  by: "any" | "category" | "container" | "layer" | "technology";
  value?: string;
}

/** What a rule asks a component to have filled in: a built-in detail, or one of the diagram's fields. */
export type RuleDetail = "owner" | "technology" | "description" | "link" | `field:${string}`;

/**
 * A rule the team's diagrams should keep, checked on every architecture tab and internal design (as ArchiMate and
 * fitness functions do, in a form anyone can set up): connections that mustn't exist, details every component of a
 * kind needs, the protocols connections may use, and how many connections one component may have.
 */
export type ArchitectureRule = { id: string; name?: string } & (
  | { kind: "forbid-connection"; from: RuleMatch; to: RuleMatch }
  | { kind: "require-detail"; match: RuleMatch; detail: RuleDetail }
  | { kind: "allowed-protocols"; match: RuleMatch; protocols: string[] }
  | { kind: "max-connections"; match: RuleMatch; max: number }
);
