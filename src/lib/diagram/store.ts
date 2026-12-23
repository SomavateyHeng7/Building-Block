import { replaceInDiagram, type ReplaceOptions } from "./features/replace";
import { boxOf, freeSpot } from "./layout/guides";
import { dropLonelyRefs, syncLinkedComponents, unlinkedCopy } from "./features/linkedViews";
import { MAX_RULES } from "./features/rules";
import { paintEdge, paintNode, styleOfEdge, styleOfNode, type CopiedStyle } from "./features/formatPainter";
import { create } from "zustand";
import { createBlankDiagram, createBlankSection, createId, isSequenceSection } from "./factory";
import { hasBranding } from "./export/branding";
import { MAX_CHECKPOINTS, snapshotOf, nextCheckpointName, type Checkpoint } from "./persistence/checkpoints";
import { MAX_COMMENTS, commentTargets, mergeComments, type MergeResult } from "./features/comments";
import { nextLegendColor } from "./palette";
import { isFlowchart, shapeInfo } from "./shapes";
import { NEW_LINE_SIZE, freeLineBox } from "./freeLine";
import { syncLinkedParticipants } from "./sequence/sequence";
import { l1Neighbours, lastProtocol, withL1Context } from "./features/levelTools";
import {
  absolutePosition,
  ancestorIds,
  hasAncestorIn,
  nestingDepth,
  arrangeNodes,
  fitContainerToContents,
  groupIntoContainer,
  growContainerToFit,
  MIN_NODE_SIZE,
  restyleContainer,
  suggestConnectionSides,
  containerAt,
  containerInsets,
  tidyContainer,
  dropIntoContainers,
  restackNodes,
  type ArrangeOp,
  type StackOp,
} from "./layout/layout";
import { tidyLayout, type TidyDirection } from "./layout/autoLayout";
import { mergeImportExtras } from "./import/mergeImport";
import { withAutoSides } from "./layout/autoSides";
import { numberInFlowOrder } from "./layout/flowOrder";
import { MAX_CUSTOM_ICONS, type CustomIconKey } from "./features/customIcons";
import { MAX_LAYERS, MAX_LAYER_NAME, isLocked, lockedIds, hiddenIds } from "./features/layers";
import { MAX_FIELDS, MAX_FIELD_VALUE, fieldNameTaken, fillFromCsv, tidyFieldName, type CsvFillResult } from "./features/fields";
import type {
  ArchitectureRule,
  BlockColorKey,
  BlockNodeData,
  BlockShape,
  BlockTextStyle,
  CanvasGuides,
  FreeLine,
  Layer,
  ShapeRotation,
  Branding,
  ComponentDetail,
  ConnectionSide,
  ContainerStyle,
  Diagram,
  DiagramEdge,
  DiagramNode,
  DiagramSection,
  LegendEntry,
  NodeDetails,
  Position,
  ReviewComment,
  SequenceDiagram,
  Size,
  TextNodeData,
} from "./types";

/** Legend categories a flowchart shape takes when added, by name (as in the Flowchart template's legend). */
const SHAPE_CATEGORY: Partial<Record<BlockShape, RegExp>> = {
  process: /\b(step|process)\b/i,
  decision: /decision/i,
  terminal: /\b(start|end)\b/i,
  data: /\b(data|input|output)\b/i,
  document: /document/i,
  database: /\b(database|store|data)\b/i,
  subprocess: /\b(subprocess|step|process)\b/i,
};
const STEP_CATEGORY = /\b(step|process)\b/i;

function touch(diagram: Diagram): Diagram {
  return { ...diagram, updatedAt: new Date().toISOString() };
}

function mapActiveSection(
  diagram: Diagram,
  fn: (nodes: DiagramNode[]) => DiagramNode[],
): Diagram {
  return mapActiveSectionFull(diagram, (section) => ({ ...section, nodes: fn(section.nodes) }));
}

/** Internal designs are one level deep, so whatever lands in one can't carry its own. */
function withoutDetail(node: DiagramNode): DiagramNode {
  if (node.data.kind !== "block" || !node.data.detail) return node;
  return { ...node, data: { ...node.data, detail: undefined } };
}

/**
 * Applies a change to the view on screen as a whole (nodes and connections together): the active
 * tab, or the internal design of the component that is open. An emptied internal design is dropped.
 */
function mapActiveSectionFull(diagram: Diagram, fn: (section: DiagramSection) => DiagramSection): Diagram {
  const view = getActiveSection(diagram);
  if (!view.parent) {
    const sections = diagram.sections.map((section) => (section.id === view.id ? fn(section) : section));
    return touch({ ...diagram, sections });
  }
  const { section: owner, component } = view.parent;
  const changed = fn(view);
  const nodes = changed.nodes.map(withoutDetail);
  const detail: ComponentDetail | undefined = nodes.length
    ? { nodes, ...(changed.edges?.length ? { edges: changed.edges } : {}), ...(changed.guides ? { guides: changed.guides } : {}) }
    : undefined;
  const sections = diagram.sections.map((section) =>
    section.id === owner.id
      ? {
          ...section,
          nodes: section.nodes.map((node) =>
            node.id === component.id && node.data.kind === "block" ? { ...node, data: { ...node.data, detail } } : node,
          ),
        }
      : section,
  );
  return touch({ ...diagram, sections });
}

/** Applies `fn` to every node in the diagram, including those inside internal designs. */
function mapEveryNode(diagram: Diagram, fn: (node: DiagramNode) => DiagramNode): DiagramSection[] {
  return diagram.sections.map((section) => ({
    ...section,
    nodes: section.nodes.map((node) => {
      const mapped = fn(node);
      return mapped.data.kind === "block" && mapped.data.detail
        ? { ...mapped, data: { ...mapped.data, detail: { ...mapped.data.detail, nodes: mapped.data.detail.nodes.map(fn) } } }
        : mapped;
    }),
  }));
}

/**
 * Whether a new or moved connection joins the sides that face each other. If so, it gets automatic sides and keeps
 * facing as the components move; picking other sides on purpose (a line round the back, a loop) keeps them.
 * No sides given counts as facing.
 */
function facesEachOther(nodes: DiagramNode[], edge: NewConnection): boolean {
  if (!edge.sourceSide && !edge.targetSide) return true;
  const facing = suggestConnectionSides(nodes, edge.source, edge.target);
  return facing.sourceSide === edge.sourceSide && facing.targetSide === edge.targetSide;
}

/** Connections are dropped with the components they join. */
function withoutDanglingEdges(section: DiagramSection): DiagramSection {
  if (!section.edges?.length) return section;
  const ids = new Set(section.nodes.map((node) => node.id));
  const edges = section.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target));
  return edges.length === section.edges.length ? section : { ...section, edges };
}

/** Adds pasted or duplicated nodes and connections; containers they landed in grow to fit them. */
function withAdded(section: DiagramSection, added: DiagramNode[], edges: DiagramEdge[]): DiagramSection {
  const parents = new Set(added.flatMap((node) => (node.parentId ? [node.parentId] : [])));
  const nodes = [...parents].reduce((current, id) => growContainerToFit(current, id), [...section.nodes, ...added]);
  return { ...section, nodes, ...(edges.length ? { edges: [...(section.edges ?? []), ...edges] } : {}) };
}

/** Connections whose two ends are both in `idMap`, copied onto the new ids. */
function copyEdges(edges: DiagramEdge[] | undefined, idMap: Map<string, string>): DiagramEdge[] {
  return (edges ?? [])
    .filter((edge) => idMap.has(edge.source) && idMap.has(edge.target))
    .map((edge) => ({ ...edge, id: createId("edge"), source: idMap.get(edge.source)!, target: idMap.get(edge.target)! }));
}

const HISTORY_LIMIT = 100;
/** Edits sharing a coalesce key within this window collapse into one undo step. */
const COALESCE_MS = 800;

/** After the pointer is let go, edits from the same press still join it for this long (a drag's last move lands then). */
const RELEASE_MS = 300;

/**
 * The pointer press edits happen in (`notePointerDown`/`notePointerUp`, from the editor). A drag is one undo step
 * however long it pauses, and a new press always starts a new step, even straight after the last one.
 */
const pointer = { press: 0, down: false, releasedAt: 0 };

/** Called on every pointer press in the editor (capture phase, before anything edits). */
export function notePointerDown() {
  pointer.press += 1;
  pointer.down = true;
}

/** Called when the pointer is let go or the press is cancelled. */
export function notePointerUp() {
  if (!pointer.down) return;
  pointer.down = false;
  pointer.releasedAt = Date.now();
}

let lastCommit: { key: string | null; at: number; press: number } = { key: null, at: 0, press: 0 };

/**
 * Applies a diagram change and records the previous diagram for undo.
 * Pass a coalesceKey for bursts of edits (drags, typing) so they undo as one step: edits with the same key join
 * while the same pointer press lasts (a drag, however slow), or else within `COALESCE_MS` of each other (typing).
 */
function commit(state: DiagramState, changed: Diagram, coalesceKey?: string) {
  // Sequence participants that stand for a component follow its name and colour, and connections with automatic
  // sides face their components wherever they moved, whatever the edit was.
  const diagram = withAutoSides(syncLinkedParticipants(syncLinkedComponents(state.diagram, changed)));
  const now = Date.now();
  const pressed = pointer.down || now - pointer.releasedAt < RELEASE_MS;
  const coalesce =
    coalesceKey !== undefined &&
    coalesceKey === lastCommit.key &&
    pointer.press === lastCommit.press &&
    (pressed || now - lastCommit.at < COALESCE_MS);
  lastCommit = { key: coalesceKey ?? null, at: now, press: pointer.press };
  return {
    diagram,
    past: coalesce ? state.past : [...state.past, state.diagram].slice(-HISTORY_LIMIT),
    future: [],
  };
}

/**
 * Every selected connection: the one in `selectedEdgeId` and those picked with it. Code that sets only
 * `selectedEdgeId` (to another connection, or none) leaves a single one, or none, selected.
 */
export function selectedEdgeIdsOf(state: { selectedEdgeId: string | null; selectedEdgeIds: string[] }): string[] {
  if (!state.selectedEdgeId) return [];
  return state.selectedEdgeIds.includes(state.selectedEdgeId) ? state.selectedEdgeIds : [state.selectedEdgeId];
}

/** Boxes and connections can't be added to a sequence tab: it has no canvas for them. */
function onSequenceTab(diagram: Diagram): boolean {
  return isSequenceSection(getActiveSection(diagram));
}

/** Drops selected ids that no longer exist in the diagram's active section. */
function keepExisting(diagram: Diagram, ids: string[]): string[] {
  const nodes = getActiveSection(diagram).nodes;
  return ids.filter((id) => nodes.some((node) => node.id === id));
}

/** The exact earlier diagram, not a copy, so undoing back to what was saved counts as saved. */
function restore(state: DiagramState, restored: Diagram) {
  lastCommit = { key: null, at: 0, press: pointer.press };
  const edgeStillThere = (getActiveSection(restored).edges ?? []).some((edge) => edge.id === state.selectedEdgeId);
  return {
    diagram: restored,
    selectedNodeIds: keepExisting(restored, state.selectedNodeIds),
    selectedEdgeId: edgeStillThere ? state.selectedEdgeId : null,
  };
}

/** Selected nodes plus everything inside selected containers, however deep. */
function withDescendants(nodes: DiagramNode[], ids: string[]): DiagramNode[] {
  const included = new Set(ids);
  return nodes.filter((node) => included.has(node.id) || hasAncestorIn(node, nodes, included));
}

/**
 * Drops the `removed` nodes. What was in a removed container stays where it is on screen, in the nearest
 * container around it that is kept, or on the canvas.
 */
function withoutNodes(nodes: DiagramNode[], removed: ReadonlySet<string>): DiagramNode[] {
  return nodes
    .filter((node) => !removed.has(node.id))
    .map((node) => {
      if (!node.parentId || !removed.has(node.parentId)) return node;
      const keptId = ancestorIds(node, nodes).find((id) => !removed.has(id));
      const kept = keptId ? nodes.find((candidate) => candidate.id === keptId) : undefined;
      const absolute = absolutePosition(node, nodes);
      const offset = kept ? absolutePosition(kept, nodes) : { x: 0, y: 0 };
      const rest = { ...node };
      delete rest.parentId;
      return {
        ...rest,
        position: { x: absolute.x - offset.x, y: absolute.y - offset.y },
        ...(kept ? { parentId: kept.id } : {}),
        data: node.data.kind === "block" ? { ...node.data, containerId: kept?.id ?? null } : node.data,
      };
    });
}

/**
 * After a layout moved things, puts the locked ones (and what's inside a locked container) back as they were, so a
 * locked shape stays put whatever tidies the tab.
 */
function keepLockedInPlace(before: readonly DiagramNode[], after: DiagramNode[], layers: readonly Layer[] | undefined): DiagramNode[] {
  const locked = lockedIds(before, layers);
  if (!locked.size) return after;
  const old = new Map(before.map((node) => [node.id, node]));
  return after.map((node) => {
    const was = old.get(node.id);
    if (!was) return node;
    return locked.has(node.id) || hasAncestorIn(was, before, locked) ? was : node;
  });
}

interface ClipboardEntry {
  node: DiagramNode;
  /** Canvas position at copy time, used when the original parent isn't available on paste. */
  absolute: Position;
}

let clipboard: ClipboardEntry[] = [];
let clipboardEdges: DiagramEdge[] = [];
let pasteCount = 0;
const PASTE_OFFSET = 24;

function toClipboard(nodes: DiagramNode[], ids: string[]): ClipboardEntry[] {
  return withDescendants(nodes, ids).map((node) => ({ node, absolute: absolutePosition(node, nodes) }));
}

/** Gives clipboard nodes fresh ids, offsets them, and re-attaches them to a parent where possible. */
function materialize(
  entries: ClipboardEntry[],
  current: DiagramNode[],
  offset: number,
): { nodes: DiagramNode[]; idMap: Map<string, string> } {
  const idMap = new Map(entries.map(({ node }) => [node.id, createId(node.type)]));
  const nodes = entries.map(({ node, absolute }) => {
    const copiedParent = node.parentId ? idMap.get(node.parentId) : undefined;
    const existingParent =
      !copiedParent && node.parentId && current.some((candidate) => candidate.id === node.parentId)
        ? node.parentId
        : undefined;
    const parentId = copiedParent ?? existingParent;
    const position = copiedParent
      ? node.position
      : existingParent
        ? { x: node.position.x + offset, y: node.position.y + offset }
        : { x: absolute.x + offset, y: absolute.y + offset };
    // A copy is a new component, not another view of the same one.
    return unlinkedCopy({
      ...node,
      id: idMap.get(node.id)!,
      parentId,
      position,
      data: node.data.kind === "block" ? { ...node.data, containerId: parentId ?? null } : { ...node.data },
    } as DiagramNode);
  });
  return { nodes, idMap };
}

/**
 * Like `materialize`, but puts the copied boxes with the top-left of what they cover at `at` (a canvas point). The
 * boxes whose container wasn't copied come out on the canvas, not in it: the caller drops them into whatever
 * container is under them.
 */
function pasteAt(
  entries: ClipboardEntry[],
  current: DiagramNode[],
  at: Position,
): { nodes: DiagramNode[]; idMap: Map<string, string> } {
  const copied = new Set(entries.map(({ node }) => node.id));
  const leading = entries.filter(({ node }) => !node.parentId || !copied.has(node.parentId));
  const left = Math.min(...leading.map(({ absolute }) => absolute.x));
  const top = Math.min(...leading.map(({ absolute }) => absolute.y));
  const { nodes, idMap } = materialize(entries, current, 0);
  const leadingIds = new Set(leading.map(({ node }) => idMap.get(node.id)));
  const absoluteOf = new Map(entries.map(({ node, absolute }) => [idMap.get(node.id), absolute]));
  return {
    idMap,
    nodes: nodes.map((node) => {
      if (!leadingIds.has(node.id)) return node;
      const absolute = absoluteOf.get(node.id)!;
      const position = { x: Math.round(at.x + absolute.x - left), y: Math.round(at.y + absolute.y - top) };
      return {
        ...node,
        parentId: undefined,
        position,
        data: node.data.kind === "block" ? { ...node.data, containerId: null } : node.data,
      };
    }),
  };
}

/** The look Copy style took (Format Painter); like the clipboard, it isn't part of the diagram. */
let copiedStyle: CopiedStyle | null = null;

/** Whether there's a copied look to paste (for menus that grey Paste style out). */
export function hasCopiedStyle(): boolean {
  return copiedStyle !== null;
}

/** Whether there's anything to paste (for menus that grey Paste out). */
export function hasClipboard(): boolean {
  return clipboard.length > 0;
}

export interface NewConnection {
  source: string;
  target: string;
  sourceSide?: ConnectionSide;
  targetSide?: ConnectionSide;
  /** Where along its side each end joins, 0–1 (`DiagramEdge.sourceAt`); absent is the middle. */
  sourceAt?: number;
  targetAt?: number;
}

export type ConnectionPatch = Partial<Omit<DiagramEdge, "id" | "source" | "target">>;
export type ComponentsPatch = Partial<Pick<BlockNodeData, "technology" | "owner" | "shape" | "icon">>;

export interface NodesChangeOptions {
  coalesceKey?: string;
}

interface DiagramState {
  diagram: Diagram;
  selectedNodeIds: string[];
  /**
   * The selected connection (the last one picked: the panel shows it); never set together with selected nodes.
   * Read every selected connection with `selectedEdgeIdsOf`.
   */
  selectedEdgeId: string | null;
  /** Connections picked with Shift, Cmd or Ctrl as well as `selectedEdgeId`; ignored when it isn't among them. */
  selectedEdgeIds: string[];
  past: Diagram[];
  future: Diagram[];
  undo: () => void;
  redo: () => void;
  loadDiagram: (diagram: Diagram) => void;
  renameDiagram: (name: string) => void;
  setSelection: (ids: string[]) => void;
  setSelectedEdge: (id: string | null) => void;
  /** Adds a connection to the selected ones, or takes it out (Shift, Cmd or Ctrl and a click). */
  toggleSelectedEdge: (id: string) => void;
  /** Joins two components or containers; returns the new connection's id, or null when it isn't allowed or already exists. */
  addConnection: (connection: NewConnection) => string | null;
  /** Moves one or both ends of a connection to other boxes or sides; false when it isn't allowed. */
  reconnectConnection: (id: string, ends: NewConnection) => boolean;
  /**
   * Edits a connection. Edits to the same fields in quick succession (typing) undo as one step; `ownStep` makes this
   * one its own step, for finished changes such as a caption typed on the line or a protocol chip.
   */
  updateConnection: (id: string, patch: ConnectionPatch, options?: { ownStep?: boolean; coalesceKey?: string }) => void;
  reverseConnection: (id: string) => void;
  /**
   * Changes several connections the same way in one undo step (arrows, route, line, colour, weight: the settings the
   * details panel applies to every selected line). A burst of changes to the same fields is one step.
   */
  updateConnections: (ids: string[], patch: ConnectionPatch) => void;
  /**
   * Puts a component in the middle of a connection (Visio's connector splitting): A→B becomes A→it→B. The first
   * half keeps the connection, with its caption and step; the second has its look (arrows, line, shape). Both ends
   * follow the components. Returns false when it can't go in that line. `coalesceKey` joins it to the move or the
   * drop that put the component there, as one undo step.
   */
  spliceConnection: (edgeId: string, nodeId: string, options?: { coalesceKey?: string }) => boolean;
  deleteConnections: (ids: string[]) => void;
  selectAll: () => void;
  copySelection: () => void;
  /**
   * Pastes what was copied. Without `at`, a little down and right of the last paste; with `at` (a canvas point, as
   * when pasting from the right-click menu), with the pasted boxes' top-left corner there, and into the container
   * under it, if any.
   */
  paste: (at?: Position) => void;
  duplicateSelection: () => void;
  /**
   * Format Painter: takes the look of the one selected box, or else of the selected line (not its words). Returns
   * false when there's nothing single to take it from.
   */
  copyStyle: () => boolean;
  /** Puts the copied look on every selected box and line that can show it, as one undo step. Returns how many changed. */
  pasteStyle: () => number;
  /**
   * Visio's Ctrl+drag (⌘ on a Mac): the boxes just dragged go back to where they were in `before` (the view's boxes
   * when the drag started) and copies of them, with their contents and the connections between them, are left where
   * they were dropped, dropped into whatever container is under them. The copies are selected. With the drag's
   * `coalesceKey`, the drag and the copy undo as one step. The clipboard is left alone.
   */
  dragCopy: (before: DiagramNode[], ids: string[], options?: { coalesceKey?: string }) => void;
  /**
   * Deletes nodes. A deleted container's components are kept, out of it, unless they are deleted too:
   * listed in `ids`, or with `withContents`. `edgeIds` are connections deleted in the same undo step.
   */
  deleteNodes: (ids: string[], options?: { withContents?: boolean; edgeIds?: string[] }) => void;
  /** Wraps the components among `ids` in a new container and selects it; returns its id, or null with no component. */
  groupNodes: (ids: string[]) => string | null;
  /**
   * Removes the containers among `ids`, and those holding components among them, keeping every component
   * where it is on screen. The released components are selected.
   */
  ungroupNodes: (ids: string[]) => void;
  arrangeSelection: (op: ArrangeOp) => void;
  /** Brings the selected boxes to the front, or sends them to the back (`restackNodes`). */
  restackSelection: (op: StackOp) => void;
  fitContainer: (id: string) => void;
  /** Fits every container in the active section that has components. */
  fitAllContainers: () => void;
  tidyContainer: (id: string) => void;
  setShowTechnology: (show: boolean) => void;
  /** Sets the logo and accent colour added to exports; undefined (or an empty one) removes them. */
  setBranding: (branding: Branding | undefined) => void;
  /** Adds a picture as an icon of this diagram and returns its key (null when the diagram has as many as it can hold). */
  addCustomIcon: (label: string, image: string) => CustomIconKey | null;
  /** Removes one of the diagram's own icons, and takes it off every component showing it, in one undo step. */
  removeCustomIcon: (key: CustomIconKey) => void;
  /** Adds a review comment about a node or connection; returns it, or null when there is no text or no such target. */
  addComment: (targetId: string, text: string, author: string) => ReviewComment | null;
  setCommentResolved: (id: string, resolved: boolean) => void;
  deleteComment: (id: string) => void;
  /** Keeps the diagram as it is now under a name; returns it, or null at the limit (MAX_CHECKPOINTS). */
  saveCheckpoint: (name: string) => Checkpoint | null;
  /** Puts a checkpoint's name, legend, tabs and branding back as the diagram, as one undo step. */
  restoreCheckpoint: (id: string) => void;
  /** Adds a checkpoint's architecture tabs as new tabs (named "Checkpoint — Tab"), to compare with Compare tabs. */
  addCheckpointAsTabs: (id: string) => void;
  deleteCheckpoint: (id: string) => void;
  /** Brings in the comments from another copy of this diagram (see `mergeComments`). */
  mergeComments: (incoming: ReviewComment[]) => MergeResult;
  setActiveSectionNodes: (nodes: DiagramNode[], options?: NodesChangeOptions) => void;
  /** With `parentId`, inside that container (`position` is then relative to it). */
  addContainer: (position: Position, parentId?: string | null) => void;
  /** With `shape`, a flowchart shape at its usual size, coloured by the legend category named for it if there is one. */
  addBlock: (position: Position, parentId?: string | null, colorKey?: BlockColorKey, shape?: BlockShape) => void;
  /**
   * draw.io's quick add: a new shape off one side of a component (the same kind, or `shape`), lined up with it,
   * clear of other boxes and connected from it, as one undo step. The new one is selected. With `at` (a canvas
   * point, from dragging the arrow), it is centred there instead, in the innermost container under that point.
   */
  addConnectedBlock: (sourceId: string, side: ConnectionSide, shape?: BlockShape, at?: Position) => void;
  /** Adds a text box (a heading, caption or note), in a container if given (growing it to fit), and selects it. */
  addText: (position: Position, text?: string, parentId?: string | null) => void;
  /** Sets a text box's look; undefined values go back to the defaults. */
  updateTextStyle: (id: string, patch: Pick<TextNodeData, "fontSize" | "align" | "bold" | "legend">) => void;
  /** Adds a legend box (a text box listing the categories, see `TextNodeData.legend`) and selects it. */
  addLegendBox: (position: Position, parentId?: string | null) => void;
  /** Adds a free line (Visio's Line tool, `TextNodeData.line`): an arrow pointing right, its top-left at `position`. Selects it. */
  addFreeLine: (position: Position, parentId?: string | null) => void;
  /**
   * Puts a free line's ends at `start` and `end` (in its container's coordinates, as positions are). Dragging an end
   * calls it with the drag's `coalesceKey`, so the drag is one undo step.
   */
  placeFreeLine: (id: string, start: Position, end: Position, options?: { coalesceKey?: string }) => void;
  /** Sets a free line's look (ends, colour, weight, dashes); undefined values go back to the defaults. */
  updateFreeLine: (id: string, patch: Partial<Omit<FreeLine, "start">>) => void;
  /**
   * Moves or resizes one node to exact pixel values (position is relative to its container, if in one). A
   * component's container grows to keep it inside.
   */
  setNodeGeometry: (id: string, patch: Partial<Position & Size>) => void;
  updateNodeLabel: (id: string, label: string) => void;
  /**
   * Find and replace across every tab and internal design (or one tab, with `sectionId`), as one undo step. Returns
   * how many were replaced. See `features/replace.ts` for what's covered.
   */
  replaceText: (find: string, replacement: string, options?: ReplaceOptions & { sectionId?: string }) => number;
  updateNodeColor: (id: string, colorKey: BlockColorKey) => void;
  updateNodesColor: (ids: string[], colorKey: BlockColorKey) => void;
  updateNodeDetails: (id: string, patch: NodeDetails) => void;
  /**
   * Sets the same technology, owner, shape or icon on every component among `ids` (other boxes are left alone), in one
   * undo step; typing into the field is one step. A field present with `undefined` clears it (an icon of "None").
   */
  updateComponents: (ids: string[], patch: ComponentsPatch) => void;
  /** Sets or (with undefined) removes a component's icon. */
  updateNodeIcon: (id: string, icon: BlockNodeData["icon"]) => void;
  /** Draws a component as a box, a start/end pill or a decision diamond. */
  updateNodeShape: (id: string, shape: BlockShape) => void;
  /**
   * Sets the text and outline look of every component among `ids` (Visio's Font and Line): fields given as undefined
   * go back to the usual look. Typing a colour or size in quick succession is one undo step.
   */
  updateBlockStyle: (ids: string[], patch: BlockTextStyle) => void;
  /**
   * Turns the components among `ids` a quarter (90 clockwise, -90 anticlockwise), about their middles, as Visio's
   * Rotate Right / Left: the box swaps its width and height, and a drawn shape (an arrow, a triangle) turns inside it.
   */
  rotateNodes: (ids: string[], turn: 90 | -90) => void;
  /** Lays the tab out again: containers in columns (or rows) following the connections. One undo step. */
  tidyDiagram: (direction: TidyDirection) => void;
  /**
   * Puts a layout worked out elsewhere (ELK runs asynchronously) in place, as Tidy does: `from` is the view's nodes
   * it was worked out from, and nothing changes (false) if the view has changed since.
   */
  applyLayout: (laid: { nodes: DiagramNode[]; edges: DiagramEdge[] }, from: DiagramNode[]) => boolean;
  /**
   * Lays out just the selected boxes (and what's inside them), from where they are: they must be in the same
   * container, or all on the canvas. Returns false when they aren't, or fewer than two are selected.
   */
  tidySelection: (direction: TidyDirection) => boolean;
  /** Locks or unlocks shapes (`DiagramNode.locked`). */
  setLocked: (ids: string[], locked: boolean) => void;
  /** Adds a layer at the end of the list; returns its id, or null at the most there can be. */
  addLayer: (name?: string) => string | null;
  updateLayer: (id: string, patch: { name?: string; hidden?: boolean; locked?: boolean }) => void;
  /** Takes a layer away; what was on it stays, on no layer. */
  removeLayer: (id: string) => void;
  /** Puts shapes on a layer, or on none. */
  setNodesLayer: (ids: string[], layer: string | undefined) => void;
  /** The ruler guides of the view on screen. */
  setGuides: (guides: CanvasGuides, options?: { coalesceKey?: string }) => void;
  /** Alt text for the tab on screen (`DiagramSection.alt`). */
  setSectionAlt: (alt: string) => void;
  /** Adds one of the diagram's own fields; false when the name is empty, taken or there are too many. */
  addField: (name: string) => boolean;
  /** Renames a field, on every shape that has a value for it; false when the new name is empty or taken. */
  renameField: (from: string, to: string) => boolean;
  /** Takes a field away, with its values on every shape. */
  removeField: (name: string) => void;
  /** Sets (or, when blank, clears) a field's value on shapes in the view on screen. */
  setNodeField: (ids: string[], name: string, value: string) => void;
  /** Fills details and fields from CSV (`fillFromCsv`), as one undo step. */
  fillFieldsFromCsv: (text: string) => CsvFillResult;
  /**
   * Shows components of the view on screen on another tab too, as linked copies (one component, many views): placed
   * beside what's there, with the connections between them. Ones the tab already shows are skipped.
   */
  showOnTab: (ids: string[], sectionId: string) => { added: number; already: number };
  /** Makes these copies stand on their own again: they stop following the other views. */
  unlinkNodes: (ids: string[]) => void;
  /** Adds an architecture rule; false when there are already `MAX_RULES`. */
  addRule: (rule: ArchitectureRule) => boolean;
  /** Replaces a rule (typing in its form joins one undo step per rule). */
  updateRule: (rule: ArchitectureRule) => void;
  removeRule: (id: string) => void;
  /** Shows or hides the step numbers on connections. */
  setNumberConnections: (show: boolean) => void;
  /** Numbers the connections 1, 2, 3… in the order the flow reaches them, and shows the numbers. */
  numberConnectionsInFlowOrder: () => void;
  updateContainerStyle: (id: string, patch: ContainerStyle) => void;
  updateLegendEntry: (key: BlockColorKey, patch: Partial<LegendEntry>) => void;
  addLegendEntry: () => BlockColorKey;
  /** Removes a category. Items using it move to `replacement`, or become unassigned without one. */
  removeLegendEntry: (key: BlockColorKey, replacement?: BlockColorKey) => void;
  /** Moves a category to `index` in the legend, the order the palette and exports show. */
  moveLegendEntry: (key: BlockColorKey, index: number) => void;
  setActiveSection: (id: string) => void;
  /** Opens a component's internal design (L2). Navigation, like switching tabs: not an edit. */
  openDetail: (componentId: string) => void;
  /** Back from an internal design to the tab it belongs to, with its component selected. */
  closeDetail: () => void;
  /**
   * Inside an internal design: draws the components its owner connects to at L1, which the design doesn't show yet,
   * in a dashed "Connected at L1" container, and selects them. One undo step. Returns how many were added.
   */
  addL1Context: () => number;
  /** Adds a tab of either kind and opens it. */
  addSection: (name?: string, kind?: DiagramSection["kind"]) => void;
  /** Changes the sequence diagram on the open sequence tab; does nothing on other tabs. */
  updateSequence: (fn: (sequence: SequenceDiagram) => SequenceDiagram, coalesceKey?: string) => void;
  /** Adds imported tabs (and the legend entries they use) after the others, and opens the first. */
  /** With `extras`, the import's layers and fields join the diagram's (`mergeImportExtras`). */
  addImportedSections: (sections: DiagramSection[], legend: LegendEntry[], extras?: { layers?: Layer[]; fields?: string[] }) => void;
  /** Adds categories (e.g. from a preset) whose names the legend doesn't have yet, and returns how many were added. */
  addLegendEntries: (entries: { label: string; color: string }[]) => number;
  renameSection: (id: string, name: string) => void;
  deleteSection: (id: string) => void;
  duplicateSection: (id: string) => void;
}

/** Puts a laid-out copy of the view on screen in its place (locked shapes stay put), as one undo step. */
function applyArrangement(state: DiagramState, view: ActiveView, tidied: { nodes: DiagramNode[]; edges: DiagramEdge[] }): Partial<DiagramState> | DiagramState {
  const nodes = keepLockedInPlace(view.nodes, tidied.nodes, state.diagram.layers);
  const edges = tidied.edges;
  const same =
    nodes.every((node, index) => {
      const before = view.nodes[index];
      return (
        before.position.x === node.position.x &&
        before.position.y === node.position.y &&
        before.size.width === node.size.width &&
        before.size.height === node.size.height
      );
    }) && edges.every((edge, index) => JSON.stringify(edge) === JSON.stringify(view.edges?.[index]));
  if (same) return state;
  return commit(
    state,
    mapActiveSectionFull(state.diagram, (section) => ({ ...section, nodes, ...(section.edges?.length ? { edges } : {}) })),
  );
}

export const useDiagramStore = create<DiagramState>((set, get) => ({
  diagram: createBlankDiagram(),
  selectedNodeIds: [],
  selectedEdgeId: null,
  selectedEdgeIds: [],
  past: [],
  future: [],

  undo: () =>
    set((state) => {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return {
        ...restore(state, previous),
        past: state.past.slice(0, -1),
        future: [state.diagram, ...state.future],
      };
    }),

  redo: () =>
    set((state) => {
      const next = state.future[0];
      if (!next) return state;
      return {
        ...restore(state, next),
        past: [...state.past, state.diagram],
        future: state.future.slice(1),
      };
    }),

  loadDiagram: (diagram) => {
    lastCommit = { key: null, at: 0, press: pointer.press };
    set({ diagram, selectedNodeIds: [], selectedEdgeId: null, past: [], future: [] });
  },

  renameDiagram: (name) =>
    set((state) => commit(state, touch({ ...state.diagram, name }), "rename-diagram")),

  setSelection: (ids) =>
    set((state) =>
      ids.length ? { selectedNodeIds: ids, selectedEdgeId: null, selectedEdgeIds: [] } : { selectedNodeIds: ids, selectedEdgeId: state.selectedEdgeId },
    ),

  setSelectedEdge: (id) =>
    set((state) => ({ selectedEdgeId: id, selectedEdgeIds: id ? [id] : [], selectedNodeIds: id ? [] : state.selectedNodeIds })),

  toggleSelectedEdge: (id) =>
    set((state) => {
      const current = selectedEdgeIdsOf(state);
      if (current.includes(id)) {
        const rest = current.filter((other) => other !== id);
        return { selectedEdgeIds: rest, selectedEdgeId: rest[rest.length - 1] ?? null };
      }
      return { selectedEdgeIds: [...current, id], selectedEdgeId: id, selectedNodeIds: [] };
    }),

  addConnection: (requested) => {
    const { diagram } = useDiagramStore.getState();
    const section = getActiveSection(diagram);
    const { source, target } = requested;
    const known = (id: string) => section.nodes.some((node) => node.id === id && node.type !== "text");
    if (source === target || !known(source) || !known(target)) return null;
    // One on the facing sides (or none given) follows the components, starting on the sides that face now; one glued
    // to a point along a side stays there, as when an end is moved (`reconnectConnection`).
    const glued = (at: number | undefined) => at !== undefined && at !== 0.5;
    const auto = !glued(requested.sourceAt) && !glued(requested.targetAt) && facesEachOther(section.nodes, requested);
    const facing = auto ? suggestConnectionSides(section.nodes, source, target) : undefined;
    const sourceSide = facing?.sourceSide ?? requested.sourceSide;
    const targetSide = facing?.targetSide ?? requested.targetSide;
    const exists = (section.edges ?? []).some(
      (edge) =>
        edge.source === source &&
        edge.target === target &&
        edge.sourceSide === sourceSide &&
        edge.targetSide === targetSide,
    );
    if (exists) return null;
    const id = createId("edge");
    // Starts with the protocol of the newest connection here; flowchart lines don't have protocols.
    const flowchart = isFlowchart(section.nodes);
    const protocol = flowchart ? undefined : lastProtocol(section.edges);
    const edge: DiagramEdge = {
      id,
      source,
      target,
      ...(sourceSide ? { sourceSide } : {}),
      ...(targetSide ? { targetSide } : {}),
      ...(auto ? { autoSides: true } : {}),
      // Glued to a point along a side (Visio's glue to shape geometry): kept, unless the sides follow the components.
      ...(glued(requested.sourceAt) ? { sourceAt: requested.sourceAt } : {}),
      ...(glued(requested.targetAt) ? { targetAt: requested.targetAt } : {}),
      ...(protocol ? { protocol } : {}),
      // New connections are right-angled (no shape stored), as in Visio, so each run can be dragged.
    };
    set((state) => ({
      ...commit(
        state,
        mapActiveSectionFull(state.diagram, (current) => ({ ...current, edges: [...(current.edges ?? []), edge] })),
      ),
      selectedEdgeId: id,
      selectedNodeIds: [],
    }));
    return id;
  },

  // Blank text is stored as undefined so it drops out of saved JSON.
  updateConnection: (id, patch, options) =>
    set((state) => {
      const cleaned = Object.fromEntries(
        Object.entries(patch).map(([field, value]) => [field, typeof value === "string" && !value.trim() ? undefined : value]),
      ) as ConnectionPatch;
      return commit(
        state,
        mapActiveSectionFull(state.diagram, (section) => ({
          ...section,
          edges: (section.edges ?? []).map((edge) => (edge.id === id ? { ...edge, ...cleaned } : edge)),
        })),
        options?.ownStep ? undefined : (options?.coalesceKey ?? `edge:${id}:${Object.keys(patch).join(",")}`),
      );
    }),

  updateConnections: (ids, patch) =>
    set((state) => {
      const chosen = new Set(ids);
      if (!chosen.size) return state;
      return commit(
        state,
        mapActiveSectionFull(state.diagram, (section) => ({
          ...section,
          edges: (section.edges ?? []).map((edge) => (chosen.has(edge.id) ? { ...edge, ...patch } : edge)),
        })),
        `edges:${[...chosen].sort().join(",")}:${Object.keys(patch).join(",")}`,
      );
    }),

  // A moved end attaches to the side it was dropped on, and any bend or moved run is dropped since it was placed for
  // the old route.
  reconnectConnection: (id, { source, target, sourceSide, targetSide, sourceAt, targetAt }) => {
    const section = getActiveSection(useDiagramStore.getState().diagram);
    const known = (nodeId: string) => section.nodes.some((node) => node.id === nodeId && node.type !== "text");
    if (source === target || !known(source) || !known(target)) return false;
    if (!(section.edges ?? []).some((edge) => edge.id === id)) return false;
    set((state) =>
      commit(
        state,
        mapActiveSectionFull(state.diagram, (current) => ({
          ...current,
          edges: (current.edges ?? []).map((edge) => {
            if (edge.id !== id) return edge;
            const moved: DiagramEdge = { ...edge, source, target, sourceSide, targetSide };
            if (!sourceSide) delete moved.sourceSide;
            if (!targetSide) delete moved.targetSide;
            delete moved.bend;
            delete moved.runs;
            delete moved.endRuns;
            delete moved.runsShape;
            if (sourceAt === undefined || sourceAt === 0.5) delete moved.sourceAt;
            else moved.sourceAt = sourceAt;
            if (targetAt === undefined || targetAt === 0.5) delete moved.targetAt;
            else moved.targetAt = targetAt;
            // Dropped on the facing sides, it keeps following the components; on any other, or glued to a point along
            // a side, it stays there.
            if (moved.sourceAt === undefined && moved.targetAt === undefined && facesEachOther(current.nodes, { source, target, sourceSide, targetSide })) moved.autoSides = true;
            else delete moved.autoSides;
            return moved;
          }),
        })),
      ),
    );
    return true;
  },

  spliceConnection: (edgeId, nodeId, options) => {
    const section = getActiveSection(useDiagramStore.getState().diagram);
    const edge = section.edges?.find((candidate) => candidate.id === edgeId);
    const node = section.nodes.find((candidate) => candidate.id === nodeId);
    if (!edge || node?.type !== "block" || edge.source === nodeId || edge.target === nodeId) return false;
    const first: DiagramEdge = { ...edge, target: nodeId, autoSides: true };
    delete first.sourceSide;
    delete first.targetSide;
    delete first.bend;
    delete first.runs;
    delete first.endRuns;
    delete first.runsShape;
    delete first.labelOffset;
    const second: DiagramEdge = {
      id: createId("edge"),
      source: nodeId,
      target: edge.target,
      autoSides: true,
      ...(edge.direction ? { direction: edge.direction } : {}),
      ...(edge.style ? { style: edge.style } : {}),
      ...(edge.shape ? { shape: edge.shape } : {}),
    };
    set((state) => ({
      ...commit(
        state,
        mapActiveSectionFull(state.diagram, (current) => ({
          ...current,
          edges: (current.edges ?? []).flatMap((candidate) => (candidate.id === edgeId ? [first, second] : [candidate])),
        })),
        options?.coalesceKey,
      ),
      selectedNodeIds: [nodeId],
      selectedEdgeId: null,
    }));
    return true;
  },

  reverseConnection: (id) =>
    set((state) =>
      commit(
        state,
        mapActiveSectionFull(state.diagram, (section) => ({
          ...section,
          edges: (section.edges ?? []).map((edge) =>
            edge.id === id
              ? {
                  ...edge,
                  source: edge.target,
                  target: edge.source,
                  sourceSide: edge.targetSide,
                  targetSide: edge.sourceSide,
                  // The ends stay where they join; the marks stay start and end, so they swap round as an arrow does.
                  sourceAt: edge.targetAt,
                  targetAt: edge.sourceAt,
                  // The same line drawn the other way: its runs come in the opposite order.
                  ...(edge.runs ? { runs: [...edge.runs].reverse() } : {}),
                  ...(edge.endRuns ? { endRuns: [edge.endRuns[1], edge.endRuns[0]] as [number, number] } : {}),
                }
              : edge,
          ),
        })),
      ),
    ),

  deleteConnections: (ids) =>
    set((state) => {
      const doomed = new Set(ids);
      const present = (getActiveSection(state.diagram).edges ?? []).some((edge) => doomed.has(edge.id));
      if (!present) return state;
      return {
        ...commit(
          state,
          mapActiveSectionFull(state.diagram, (section) => ({
            ...section,
            edges: (section.edges ?? []).filter((edge) => !doomed.has(edge.id)),
          })),
        ),
        selectedEdgeId: state.selectedEdgeId && doomed.has(state.selectedEdgeId) ? null : state.selectedEdgeId,
      };
    }),

  // What a hidden layer hides can't be picked.
  selectAll: () =>
    set((state) => {
      const nodes = getActiveSection(state.diagram).nodes;
      const hidden = hiddenIds(nodes, state.diagram.layers);
      return { selectedNodeIds: nodes.filter((node) => !hidden.has(node.id)).map((node) => node.id) };
    }),

  copySelection: () => {
    const { diagram, selectedNodeIds } = useDiagramStore.getState();
    if (!selectedNodeIds.length) return;
    const section = getActiveSection(diagram);
    clipboard = toClipboard(section.nodes, selectedNodeIds);
    const copied = new Set(clipboard.map(({ node }) => node.id));
    clipboardEdges = (section.edges ?? []).filter((edge) => copied.has(edge.source) && copied.has(edge.target));
    pasteCount = 0;
  },

  paste: (at) =>
    set((state) => {
      if (!clipboard.length || onSequenceTab(state.diagram)) return state;
      const current = getActiveSection(state.diagram).nodes;
      if (at) {
        const { nodes: pasted, idMap } = pasteAt(clipboard, current, at);
        const edges = copyEdges(clipboardEdges, idMap);
        const leading = pasted.filter((node) => !node.parentId);
        return {
          ...commit(
            state,
            mapActiveSectionFull(state.diagram, (section) => {
              const added = withAdded(section, pasted, edges);
              return { ...added, nodes: dropIntoContainers(added.nodes, leading.map(({ id, position }) => ({ id, position }))) };
            }),
          ),
          selectedNodeIds: pasted.map((node) => node.id),
          selectedEdgeId: null,
        };
      }
      pasteCount += 1;
      const { nodes: pasted, idMap } = materialize(clipboard, current, PASTE_OFFSET * pasteCount);
      const edges = copyEdges(clipboardEdges, idMap);
      return {
        ...commit(
          state,
          mapActiveSectionFull(state.diagram, (section) => withAdded(section, pasted, edges)),
        ),
        selectedNodeIds: pasted.map((node) => node.id),
        selectedEdgeId: null,
      };
    }),

  // Like copy + paste, but leaves the clipboard alone.
  duplicateSelection: () =>
    set((state) => {
      const current = getActiveSection(state.diagram).nodes;
      if (!state.selectedNodeIds.length || onSequenceTab(state.diagram)) return state;
      const { nodes: copies, idMap } = materialize(toClipboard(current, state.selectedNodeIds), current, PASTE_OFFSET);
      const edges = copyEdges(getActiveSection(state.diagram).edges, idMap);
      return {
        ...commit(
          state,
          mapActiveSectionFull(state.diagram, (section) => withAdded(section, copies, edges)),
        ),
        selectedNodeIds: copies.map((node) => node.id),
        selectedEdgeId: null,
      };
    }),

  copyStyle: () => {
    const state = useDiagramStore.getState();
    const section = getActiveSection(state.diagram);
    const node = state.selectedNodeIds.length === 1 ? section.nodes.find((candidate) => candidate.id === state.selectedNodeIds[0]) : undefined;
    const edge = !state.selectedNodeIds.length && state.selectedEdgeId ? section.edges?.find((candidate) => candidate.id === state.selectedEdgeId) : undefined;
    if (!node && !edge) return false;
    copiedStyle = node ? styleOfNode(node) : styleOfEdge(edge!);
    return true;
  },

  pasteStyle: () => {
    const style = copiedStyle;
    if (!style) return 0;
    const state = useDiagramStore.getState();
    const section = getActiveSection(state.diagram);
    const nodeIds = new Set(state.selectedNodeIds);
    const edgeIds = new Set(selectedEdgeIdsOf(state));
    let changed = 0;
    const nodes = section.nodes.map((node) => {
      if (!nodeIds.has(node.id)) return node;
      const painted = paintNode(node, style);
      if (painted !== node) changed += 1;
      return painted;
    });
    const edges = section.edges?.map((edge) => {
      if (!edgeIds.has(edge.id)) return edge;
      const painted = paintEdge(edge, style);
      if (painted !== edge) changed += 1;
      return painted;
    });
    if (changed) {
      set((current) => commit(current, mapActiveSectionFull(current.diagram, (view) => ({ ...view, nodes, ...(edges ? { edges } : {}) }))));
    }
    return changed;
  },

  dragCopy: (before, ids, options) =>
    set((state) => {
      const section = getActiveSection(state.diagram);
      if (onSequenceTab(state.diagram)) return state;
      const moved = ids.filter((id) => before.some((node) => node.id === id) && section.nodes.some((node) => node.id === id));
      if (!moved.length) return state;
      // Where the dragged boxes' top-left landed, on the canvas.
      const landed = moved.map((id) => absolutePosition(section.nodes.find((node) => node.id === id)!, section.nodes));
      const at = { x: Math.min(...landed.map((point) => point.x)), y: Math.min(...landed.map((point) => point.y)) };
      const entries = toClipboard(before, moved);
      const { nodes: copies, idMap } = pasteAt(entries, before, at);
      const edges = copyEdges(section.edges, idMap);
      const leading = copies.filter((node) => !node.parentId);
      return {
        ...commit(
          state,
          mapActiveSectionFull(state.diagram, (current) => {
            // The originals as they were (a container that grew while dragging goes back too).
            const restored = withAdded({ ...current, nodes: before }, copies, edges);
            return { ...restored, nodes: dropIntoContainers(restored.nodes, leading.map(({ id, position }) => ({ id, position }))) };
          }),
          options?.coalesceKey,
        ),
        selectedNodeIds: moved.map((id) => idMap.get(id)!),
        selectedEdgeId: null,
      };
    }),

  // Kept components stay where they are on the canvas, no longer inside a container.
  deleteNodes: (ids, options) =>
    set((state) => {
      const nodes = getActiveSection(state.diagram).nodes;
      const listed = options?.withContents ? withDescendants(nodes, ids).map((node) => node.id) : ids;
      // Locked shapes aren't deleted (unlock them first); a locked container's contents go only if picked themselves.
      const locked = lockedIds(nodes, state.diagram.layers);
      const removed = new Set(listed.filter((id) => !locked.has(id) && nodes.some((node) => node.id === id)));
      if (!removed.size) return state;
      const edgeIds = new Set(options?.edgeIds);
      return {
        ...commit(
          state,
          mapActiveSectionFull(state.diagram, (section) =>
            withoutDanglingEdges({
              ...section,
              nodes: withoutNodes(nodes, removed),
              ...(edgeIds.size && section.edges ? { edges: section.edges.filter((edge) => !edgeIds.has(edge.id)) } : {}),
            }),
          ),
        ),
        selectedNodeIds: state.selectedNodeIds.filter((id) => !removed.has(id)),
        selectedEdgeId: state.selectedEdgeId && edgeIds.has(state.selectedEdgeId) ? null : state.selectedEdgeId,
      };
    }),

  groupNodes: (ids) => {
    const nodes = getActiveSection(useDiagramStore.getState().diagram).nodes;
    const id = createId("container");
    const grouped = groupIntoContainer(nodes, ids, { id, label: "New Container" });
    if (grouped === nodes) return null;
    set((state) => ({
      ...commit(state, mapActiveSection(state.diagram, () => grouped)),
      selectedNodeIds: [id],
      selectedEdgeId: null,
    }));
    return id;
  },

  ungroupNodes: (ids) =>
    set((state) => {
      const nodes = getActiveSection(state.diagram).nodes;
      const containers = new Set(
        nodes.flatMap((node) =>
          !ids.includes(node.id) ? [] : node.type === "container" ? [node.id] : node.parentId ? [node.parentId] : [],
        ),
      );
      if (!containers.size) return state;
      return {
        ...commit(
          state,
          mapActiveSectionFull(state.diagram, (section) =>
            withoutDanglingEdges({ ...section, nodes: withoutNodes(nodes, containers) }),
          ),
        ),
        selectedNodeIds: nodes.filter((node) => node.parentId && containers.has(node.parentId)).map((node) => node.id),
        selectedEdgeId: null,
      };
    }),

  restackSelection: (op) =>
    set((state) => {
      const nodes = getActiveSection(state.diagram).nodes;
      if (!state.selectedNodeIds.length || restackNodes(nodes, state.selectedNodeIds, op) === nodes) return state;
      return commit(state, mapActiveSection(state.diagram, (current) => restackNodes(current, state.selectedNodeIds, op)));
    }),

  arrangeSelection: (op) =>
    set((state) =>
      state.selectedNodeIds.length < 2
        ? state
        : commit(
            state,
            mapActiveSection(state.diagram, (nodes) =>
              keepLockedInPlace(nodes, arrangeNodes(nodes, state.selectedNodeIds, op), state.diagram.layers),
            ),
          ),
    ),

  fitContainer: (id) =>
    set((state) =>
      commit(state, mapActiveSection(state.diagram, (nodes) => fitContainerToContents(nodes, id))),
    ),

  fitAllContainers: () =>
    set((state) =>
      commit(
        state,
        mapActiveSection(state.diagram, (nodes) =>
          // Innermost first, so each container is fitted around contents that are already fitted.
          nodes
            .filter((node) => node.type === "container")
            .sort((a, b) => nestingDepth(b, nodes) - nestingDepth(a, nodes))
            .reduce((current, container) => fitContainerToContents(current, container.id), nodes),
        ),
      ),
    ),

  tidyContainer: (id) =>
    set((state) =>
      commit(state, mapActiveSection(state.diagram, (nodes) => keepLockedInPlace(nodes, tidyContainer(nodes, id), state.diagram.layers))),
    ),

  addComment: (targetId, text, author) => {
    const body = text.trim();
    const current = get().diagram;
    if (!body || (current.comments?.length ?? 0) >= MAX_COMMENTS || !commentTargets(current).has(targetId)) return null;
    const comment: ReviewComment = {
      id: createId("comment"),
      targetId,
      author: author.trim() || "Reviewer",
      text: body,
      createdAt: new Date().toISOString(),
    };
    set((state) => commit(state, touch({ ...state.diagram, comments: [...(state.diagram.comments ?? []), comment] })));
    return comment;
  },

  setCommentResolved: (id, resolved) =>
    set((state) => {
      const comments = state.diagram.comments;
      if (!comments?.some((comment) => comment.id === id && !!comment.resolved !== resolved)) return state;
      return commit(
        state,
        touch({
          ...state.diagram,
          comments: comments.map((comment) => {
            if (comment.id !== id) return comment;
            const next = { ...comment };
            delete next.resolved;
            return resolved ? { ...next, resolved: true } : next;
          }),
        }),
      );
    }),

  deleteComment: (id) =>
    set((state) => {
      const comments = state.diagram.comments;
      if (!comments?.some((comment) => comment.id === id)) return state;
      const rest = comments.filter((comment) => comment.id !== id);
      const diagram = { ...state.diagram };
      delete diagram.comments;
      return commit(state, touch(rest.length ? { ...diagram, comments: rest } : diagram));
    }),

  saveCheckpoint: (name) => {
    const current = get().diagram;
    if ((current.checkpoints?.length ?? 0) >= MAX_CHECKPOINTS) return null;
    const checkpoint: Checkpoint = {
      id: createId("checkpoint"),
      name: name.trim().slice(0, 80) || nextCheckpointName(current.checkpoints),
      createdAt: new Date().toISOString(),
      snapshot: snapshotOf(current),
    };
    set((state) => commit(state, touch({ ...state.diagram, checkpoints: [...(state.diagram.checkpoints ?? []), checkpoint] })));
    return checkpoint;
  },

  restoreCheckpoint: (id) =>
    set((state) => {
      const checkpoint = state.diagram.checkpoints?.find((candidate) => candidate.id === id);
      if (!checkpoint) return state;
      const { snapshot } = checkpoint;
      const diagram = { ...state.diagram, name: snapshot.name, legend: snapshot.legend, sections: snapshot.sections };
      delete diagram.branding;
      if (snapshot.branding) diagram.branding = snapshot.branding;
      const keepsTab = snapshot.sections.some((section) => section.id === state.diagram.activeSectionId);
      return {
        ...commit(
          state,
          touch({ ...diagram, activeSectionId: keepsTab ? state.diagram.activeSectionId : snapshot.sections[0].id, activeDetailId: undefined }),
        ),
        selectedNodeIds: [],
        selectedEdgeId: null,
      };
    }),

  addCheckpointAsTabs: (id) =>
    set((state) => {
      const checkpoint = state.diagram.checkpoints?.find((candidate) => candidate.id === id);
      const sections = checkpoint?.snapshot.sections.filter((section) => !isSequenceSection(section) && section.nodes.length) ?? [];
      if (!checkpoint || !sections.length) return state;
      // Fresh ids, so the copies don't clash with the tabs they came from.
      const copies = sections.map((source): DiagramSection => {
        const idMap = new Map(source.nodes.map((node) => [node.id, createId(node.type)]));
        return {
          id: createId("section"),
          name: `${checkpoint.name} — ${source.name}`,
          // An old version's components are a record of then, not more views of today's.
          nodes: source.nodes.map((node) => unlinkedCopy({
            ...node,
            id: idMap.get(node.id)!,
            parentId: node.parentId ? idMap.get(node.parentId) : undefined,
            data:
              node.data.kind === "block"
                ? { ...node.data, containerId: node.data.containerId ? (idMap.get(node.data.containerId) ?? null) : null }
                : { ...node.data },
          } as DiagramNode)),
          ...(source.edges?.length ? { edges: copyEdges(source.edges, idMap) } : {}),
        };
      });
      // Categories the checkpoint used that have since been removed come back, so the copies keep their colours.
      const known = new Set(state.diagram.legend.map((entry) => entry.key));
      const missing = checkpoint.snapshot.legend.filter((entry) => !known.has(entry.key));
      return {
        ...commit(
          state,
          touch({
            ...state.diagram,
            legend: [...state.diagram.legend, ...missing],
            sections: [...state.diagram.sections, ...copies],
            activeSectionId: copies[0].id,
            activeDetailId: undefined,
          }),
        ),
        selectedNodeIds: [],
        selectedEdgeId: null,
      };
    }),

  deleteCheckpoint: (id) =>
    set((state) => {
      const checkpoints = state.diagram.checkpoints;
      if (!checkpoints?.some((checkpoint) => checkpoint.id === id)) return state;
      const rest = checkpoints.filter((checkpoint) => checkpoint.id !== id);
      const diagram = { ...state.diagram };
      delete diagram.checkpoints;
      return commit(state, touch(rest.length ? { ...diagram, checkpoints: rest } : diagram));
    }),

  mergeComments: (incoming) => {
    const current = get().diagram;
    const result = mergeComments(current.comments, incoming, commentTargets(current));
    if (result.added || result.resolved) {
      set((state) => commit(state, touch({ ...state.diagram, comments: result.comments })));
    }
    return result;
  },

  addCustomIcon: (label, image) => {
    const icons = get().diagram.icons ?? [];
    if (icons.length >= MAX_CUSTOM_ICONS) return null;
    // The same picture added twice is the icon already there.
    const existing = icons.find((icon) => icon.image === image);
    if (existing) return existing.key;
    const key: CustomIconKey = `custom-${createId("icon").replace(/[^A-Za-z0-9_-]/g, "").slice(-24)}`;
    set((state) => commit(state, touch({ ...state.diagram, icons: [...(state.diagram.icons ?? []), { key, label, image }] })));
    return key;
  },

  removeCustomIcon: (key) =>
    set((state) => {
      if (!state.diagram.icons?.some((icon) => icon.key === key)) return state;
      const icons = state.diagram.icons.filter((icon) => icon.key !== key);
      const diagram: Diagram = { ...state.diagram, icons };
      if (!icons.length) delete diagram.icons;
      return commit(
        state,
        touch({
          ...diagram,
          sections: mapEveryNode(state.diagram, (node) => {
            if (node.data.kind !== "block" || node.data.icon !== key) return node;
            const data = { ...node.data };
            delete data.icon;
            return { ...node, data };
          }),
        }),
      );
    }),

  setBranding: (branding) =>
    set((state) => {
      const next = hasBranding(branding) ? branding : undefined;
      if (next === state.diagram.branding) return state;
      const diagram = { ...state.diagram };
      delete diagram.branding;
      return commit(
        state,
        touch(next ? { ...diagram, branding: next } : diagram),
        // Dragging the colour picker undoes as one step; changing the logo is a step of its own.
        next?.logo !== state.diagram.branding?.logo ? "branding:logo" : "branding:color",
      );
    }),

  setShowTechnology: (show) =>
    set((state) => commit(state, touch({ ...state.diagram, showTechnology: show }))),

  setActiveSectionNodes: (nodes, options) =>
    set((state) =>
      commit(
        state,
        mapActiveSectionFull(state.diagram, (section) => withoutDanglingEdges({ ...section, nodes })),
        options?.coalesceKey,
      ),
    ),

  addContainer: (position, parentId = null) =>
    set((state) => {
      if (onSequenceTab(state.diagram)) return state;
      const id = createId("container");
      return {
        ...commit(
          state,
          mapActiveSection(state.diagram, (nodes) => {
            const parent = parentId ? nodes.find((node) => node.id === parentId && node.type === "container") : undefined;
            const added: DiagramNode[] = [
              ...nodes,
              {
                id,
                type: "container",
                position,
                size: { width: 320, height: 220 },
                ...(parent ? { parentId: parent.id } : {}),
                data: { kind: "container", label: "New Container" },
              },
            ];
            return parent ? growContainerToFit(added, parent.id) : added;
          }),
        ),
        selectedNodeIds: [id],
      };
    }),

  // Adding into a container grows the container so the new block is never clipped.
  addBlock: (position, parentId = null, colorKey, shape) =>
    set((state) => {
      if (onSequenceTab(state.diagram)) return state;
      const id = createId("block");
      const info = shape ? shapeInfo(shape) : undefined;
      // The category named for the shape, else the one for steps, else the first.
      const named = info
        ? (state.diagram.legend.find((entry) => SHAPE_CATEGORY[info.shape]?.test(entry.label)) ??
            state.diagram.legend.find((entry) => STEP_CATEGORY.test(entry.label)))?.key
        : undefined;
      return {
        ...commit(
          state,
          mapActiveSection(state.diagram, (nodes) => {
            const added: DiagramNode[] = [
              ...nodes,
              {
                id,
                type: "block",
                position,
                size: info ? { ...info.size } : { width: 140, height: 56 },
                parentId: parentId ?? undefined,
                data: {
                  kind: "block",
                  label: info?.defaultName ?? "New Block",
                  colorKey: colorKey ?? named ?? state.diagram.legend[0]?.key,
                  containerId: parentId ?? null,
                  ...(info && info.shape !== "process" ? { shape: info.shape } : {}),
                },
              },
            ];
            return parentId ? growContainerToFit(added, parentId) : added;
          }),
        ),
        selectedNodeIds: [id],
      };
    }),

  addConnectedBlock: (sourceId, side, shape, at) =>
    set((state) => {
      const view = getActiveSection(state.diagram);
      const source = view.nodes.find((node) => node.id === sourceId);
      if (!source || source.data.kind !== "block") return state;
      const sourceData = source.data;
      const kind = shape ?? sourceData.shape ?? "process";
      const info = shapeInfo(kind);
      const size = kind === (sourceData.shape ?? "process") ? source.size : info.size;
      const GAP = side === "left" || side === "right" ? 80 : 60;
      const place = (from: Position & Size): Position => {
        if (side === "right") return { x: from.x + from.width + GAP, y: from.y + from.height / 2 - size.height / 2 };
        if (side === "left") return { x: from.x - GAP - size.width, y: from.y + from.height / 2 - size.height / 2 };
        if (side === "bottom") return { x: from.x + from.width / 2 - size.width / 2, y: from.y + from.height + GAP };
        return { x: from.x + from.width / 2 - size.width / 2, y: from.y - GAP - size.height };
      };
      // Siblings share coordinates (all on the canvas, or all in one container): step past any in the way.
      const siblings = view.nodes.filter((node) => node.parentId === source.parentId && node.id !== source.id && node.type !== "container");
      const overlaps = (at: Position) =>
        siblings.some(
          (node) =>
            at.x < node.position.x + node.size.width + 8 &&
            at.x + size.width + 8 > node.position.x &&
            at.y < node.position.y + node.size.height + 8 &&
            at.y + size.height + 8 > node.position.y,
        );
      let parentId = source.parentId;
      let position: Position;
      if (at) {
        const inside = containerAt(view.nodes, at);
        const insets = inside ? containerInsets(inside.node.data.kind === "container" ? inside.node.data : undefined) : undefined;
        parentId = inside?.node.id;
        position = inside && insets
          ? {
              x: Math.max(insets.left, at.x - inside.abs.x - size.width / 2),
              y: Math.max(insets.top, at.y - inside.abs.y - size.height / 2),
            }
          : { x: at.x - size.width / 2, y: at.y - size.height / 2 };
      } else {
        let from = { ...source.position, ...source.size };
        position = place(from);
        for (let tries = 0; tries < 20 && overlaps(position); tries++) {
          from = { ...position, ...size };
          position = place(from);
        }
      }
      position = { x: Math.round(position.x), y: Math.round(position.y) };
      // A new decision takes a "decision" category if the legend has one (as the flowchart template does).
      const decisionKey =
        shape === "decision" ? state.diagram.legend.find((entry) => /decision/i.test(entry.label))?.key : undefined;
      const id = createId("block");
      const node: DiagramNode = {
        id,
        type: "block",
        position,
        size: { ...size },
        ...(parentId ? { parentId } : {}),
        data: {
          kind: "block",
          // A pill after a pill is where the flow ends. Off an architecture component, it's named like any new one.
          label:
            kind === "terminal" && sourceData.shape === "terminal"
              ? "End"
              : isFlowchart(view.nodes) ? info.defaultName : "New Block",
          colorKey: decisionKey ?? sourceData.colorKey,
          containerId: parentId ?? null,
          ...(kind !== "process" ? { shape: kind } : {}),
        },
      };
      const opposite: Record<ConnectionSide, ConnectionSide> = { top: "bottom", bottom: "top", left: "right", right: "left" };
      const edges = view.edges ?? [];
      // Out of a decision, the first way is "Yes" and the next "No".
      const fromDecision = sourceData.shape === "decision";
      const label = fromDecision ? (edges.some((edge) => edge.source === sourceId && edge.label === "Yes") ? "No" : "Yes") : undefined;
      const edge: DiagramEdge = {
        id: createId("edge"),
        source: sourceId,
        target: id,
        // Dropped somewhere (`at`), the sides are worked out from where it landed (`withAutoSides`), not kept from the
        // dot it was dragged from; put off that side, they face already.
        ...(at ? {} : { sourceSide: side, targetSide: opposite[side] }),
        autoSides: true,
        ...(label ? { label } : {}),
      };
      return {
        ...commit(
          state,
          mapActiveSectionFull(state.diagram, (section) => {
            const nodes = [...section.nodes, node];
            return {
              ...section,
              nodes: parentId ? growContainerToFit(nodes, parentId) : nodes,
              edges: [...(section.edges ?? []), edge],
            };
          }),
        ),
        selectedNodeIds: [id],
        selectedEdgeId: null,
      };
    }),

  addText: (position, text = "Text", parentId = null) =>
    set((state) => {
      if (onSequenceTab(state.diagram)) return state;
      const id = createId("text");
      return {
        ...commit(
          state,
          mapActiveSection(state.diagram, (nodes) => {
            const added: DiagramNode[] = [
              ...nodes,
              {
                id,
                type: "text",
                position,
                size: { width: 160, height: 32 },
                ...(parentId ? { parentId } : {}),
                data: { kind: "text", label: text },
              },
            ];
            return parentId ? growContainerToFit(added, parentId) : added;
          }),
        ),
        selectedNodeIds: [id],
      };
    }),

  addLegendBox: (position, parentId = null) =>
    set((state) => {
      if (onSequenceTab(state.diagram)) return state;
      const id = createId("text");
      return {
        ...commit(
          state,
          mapActiveSection(state.diagram, (nodes) => {
            const added: DiagramNode[] = [
              ...nodes,
              {
                id,
                type: "text",
                position,
                size: { width: 200, height: 60 },
                ...(parentId ? { parentId } : {}),
                data: { kind: "text", label: "Legend", bold: true, legend: "used" },
              },
            ];
            return parentId ? growContainerToFit(added, parentId) : added;
          }),
        ),
        selectedNodeIds: [id],
      };
    }),

  addFreeLine: (position, parentId = null) =>
    set((state) => {
      if (onSequenceTab(state.diagram)) return state;
      const id = createId("text");
      return {
        ...commit(
          state,
          mapActiveSection(state.diagram, (nodes) => {
            const added: DiagramNode[] = [
              ...nodes,
              {
                id,
                type: "text",
                position,
                size: { ...NEW_LINE_SIZE },
                ...(parentId ? { parentId } : {}),
                data: { kind: "text", label: "", line: { start: "top-left", endMark: "arrow" } },
              },
            ];
            return parentId ? growContainerToFit(added, parentId) : added;
          }),
        ),
        selectedNodeIds: [id],
      };
    }),

  placeFreeLine: (id, start, end, options) =>
    set((state) => {
      const node = getActiveSection(state.diagram).nodes.find((candidate) => candidate.id === id);
      if (node?.data.kind !== "text" || !node.data.line) return state;
      const box = freeLineBox(start, end);
      const line = node.data.line;
      if (
        box.start === line.start &&
        box.position.x === node.position.x &&
        box.position.y === node.position.y &&
        box.size.width === node.size.width &&
        box.size.height === node.size.height
      ) {
        return state;
      }
      return commit(
        state,
        mapActiveSection(state.diagram, (nodes) =>
          nodes.map((candidate) =>
            candidate.id === id && candidate.data.kind === "text" && candidate.data.line
              ? { ...candidate, position: box.position, size: box.size, data: { ...candidate.data, line: { ...candidate.data.line, start: box.start } } }
              : candidate,
          ),
        ),
        options?.coalesceKey,
      );
    }),

  updateFreeLine: (id, patch) =>
    set((state) =>
      commit(
        state,
        mapActiveSection(state.diagram, (nodes) =>
          nodes.map((node) => {
            if (node.id !== id || node.data.kind !== "text" || !node.data.line) return node;
            const line: FreeLine = { ...node.data.line, ...patch };
            for (const key of Object.keys(patch) as (keyof typeof patch)[]) if (patch[key] === undefined || patch[key] === "none") delete line[key];
            return { ...node, data: { ...node.data, line } };
          }),
        ),
        `free-line:${id}:${Object.keys(patch).sort().join(",")}`,
      ),
    ),

  updateTextStyle: (id, patch) =>
    set((state) =>
      commit(
        state,
        mapActiveSection(state.diagram, (nodes) =>
          nodes.map((node) => {
            if (node.id !== id || node.data.kind !== "text") return node;
            const data = { ...node.data, ...patch };
            for (const key of Object.keys(patch) as (keyof typeof patch)[]) if (patch[key] === undefined) delete data[key];
            return { ...node, data };
          }),
        ),
        `text-style:${id}:${Object.keys(patch).sort().join(",")}`,
      ),
    ),

  setNodeGeometry: (id, patch) =>
    set((state) => {
      const current = getActiveSection(state.diagram).nodes.find((node) => node.id === id);
      if (!current || isLocked(current, state.diagram.layers)) return state;
      const round = (value: number | undefined, fallback: number, min = -Infinity) =>
        value === undefined || !Number.isFinite(value) ? fallback : Math.max(min, Math.round(value));
      const position = { x: round(patch.x, current.position.x), y: round(patch.y, current.position.y) };
      const size = {
        width: round(patch.width, current.size.width, MIN_NODE_SIZE[current.type].width),
        height: round(patch.height, current.size.height, MIN_NODE_SIZE[current.type].height),
      };
      if (
        position.x === current.position.x &&
        position.y === current.position.y &&
        size.width === current.size.width &&
        size.height === current.size.height
      ) {
        return state;
      }
      return commit(
        state,
        mapActiveSection(state.diagram, (nodes) => {
          const next = nodes.map((node) => (node.id === id ? { ...node, position, size } : node));
          return current.parentId ? growContainerToFit(next, current.parentId) : next;
        }),
        `geometry:${id}:${Object.keys(patch).sort().join(",")}`,
      );
    }),

  replaceText: (find, replacement, options) => {
    const { diagram, count } = replaceInDiagram(useDiagramStore.getState().diagram, find, replacement, options);
    if (count) set((state) => commit(state, diagram));
    return count;
  },

  updateNodeLabel: (id, label) =>
    set((state) =>
      getActiveSection(state.diagram).nodes.find((node) => node.id === id)?.data.label === label
        ? state
        : commit(
            state,
            mapActiveSection(state.diagram, (nodes) =>
              nodes.map((node) => (node.id === id ? { ...node, data: { ...node.data, label } } : node)),
            ),
            `label:${id}`,
          ),
    ),

  updateNodeColor: (id, colorKey) =>
    set((state) =>
      commit(
        state,
        mapActiveSection(state.diagram, (nodes) =>
          nodes.map((node) => (node.id === id && node.data.kind !== "text" ? { ...node, data: { ...node.data, colorKey } } : node)),
        ),
      ),
    ),

  updateNodesColor: (ids, colorKey) =>
    set((state) =>
      commit(
        state,
        mapActiveSection(state.diagram, (nodes) =>
          nodes.map((node) =>
            ids.includes(node.id) && node.data.kind !== "text" ? { ...node, data: { ...node.data, colorKey } } : node,
          ),
        ),
      ),
    ),

  // Blank values are stored as undefined so they drop out of saved JSON.
  updateNodeDetails: (id, patch) =>
    set((state) => {
      const cleaned = Object.fromEntries(
        Object.entries(patch).map(([field, value]) => [field, value?.trim() ? value : undefined]),
      ) as NodeDetails;
      return commit(
        state,
        mapActiveSection(state.diagram, (nodes) =>
          nodes.map((node) => (node.id === id ? { ...node, data: { ...node.data, ...cleaned } } : node)),
        ),
        `details:${id}:${Object.keys(patch).join(",")}`,
      );
    }),

  updateComponents: (ids, patch) =>
    set((state) => {
      const chosen = new Set(ids);
      const nodes = getActiveSection(state.diagram).nodes;
      if (!nodes.some((node) => chosen.has(node.id) && node.data.kind === "block")) return state;
      return commit(
        state,
        mapActiveSection(state.diagram, (current) =>
          current.map((node) => {
            if (!chosen.has(node.id) || node.data.kind !== "block") return node;
            const data: BlockNodeData = { ...node.data };
            for (const [field, value] of Object.entries(patch) as [keyof ComponentsPatch, string | undefined][]) {
              const kept = typeof value === "string" && field !== "icon" && field !== "shape" ? (value.trim() ? value : undefined) : value;
              if (kept === undefined || (field === "shape" && kept === "process")) delete data[field];
              else (data as Record<string, unknown>)[field] = kept;
            }
            return { ...node, data };
          }),
        ),
        `components:${[...chosen].sort().join(",")}:${Object.keys(patch).join(",")}`,
      );
    }),

  updateNodeShape: (id, shape) =>
    set((state) =>
      commit(
        state,
        mapActiveSection(state.diagram, (nodes) =>
          nodes.map((node) => {
            if (node.id !== id || node.data.kind !== "block" || (node.data.shape ?? "process") === shape) return node;
            const data: BlockNodeData = { ...node.data, shape };
            if (shape === "process") delete data.shape;
            return { ...node, data };
          }),
        ),
      ),
    ),

  updateBlockStyle: (ids, patch) =>
    set((state) => {
      const chosen = new Set(ids);
      let changed = false;
      const diagram = mapActiveSection(state.diagram, (nodes) =>
        nodes.map((node) => {
          if (!chosen.has(node.id) || node.data.kind !== "block") return node;
          const data: BlockNodeData = { ...node.data };
          for (const [key, value] of Object.entries(patch) as [keyof BlockTextStyle, BlockTextStyle[keyof BlockTextStyle]][]) {
            if (value === undefined || value === false) delete data[key];
            else (data as Record<string, unknown>)[key] = value;
          }
          if (JSON.stringify(data) === JSON.stringify(node.data)) return node;
          changed = true;
          return { ...node, data };
        }),
      );
      if (!changed) return state;
      return commit(state, diagram, `blockStyle:${[...chosen].sort().join(",")}:${Object.keys(patch).sort().join(",")}`);
    }),

  rotateNodes: (ids, turn) =>
    set((state) => {
      const chosen = new Set(ids);
      const nodes = getActiveSection(state.diagram).nodes;
      if (!nodes.some((node) => chosen.has(node.id) && node.data.kind === "block")) return state;
      return commit(
        state,
        mapActiveSection(state.diagram, (current) =>
          current.map((node) => {
            if (!chosen.has(node.id) || node.data.kind !== "block" || isLocked(node, state.diagram.layers)) return node;
            const { width, height } = node.size;
            const turned = (((node.data.rotation ?? 0) + turn + 360) % 360) as 0 | ShapeRotation;
            const data: BlockNodeData = { ...node.data };
            // A box or pill looks the same turned; only drawn shapes keep a rotation.
            if (turned && shapeInfo(node.data.shape).path) data.rotation = turned;
            else delete data.rotation;
            return {
              ...node,
              position: { x: Math.round(node.position.x + (width - height) / 2), y: Math.round(node.position.y + (height - width) / 2) },
              size: { width: height, height: width },
              data,
            };
          }),
        ),
      );
    }),

  updateNodeIcon: (id, icon) =>
    set((state) => {
      const node = getActiveSection(state.diagram).nodes.find((candidate) => candidate.id === id);
      if (node?.data.kind !== "block" || node.data.icon === icon) return state;
      return commit(
        state,
        mapActiveSection(state.diagram, (nodes) =>
          nodes.map((candidate) =>
            candidate.id === id && candidate.data.kind === "block"
              ? { ...candidate, data: { ...candidate.data, icon } }
              : candidate,
          ),
        ),
      );
    }),

  tidyDiagram: (direction) =>
    set((state) => {
      const view = getActiveSection(state.diagram);
      if (onSequenceTab(state.diagram) || !view.nodes.length) return state;
      return applyArrangement(state, view, tidyLayout(view.nodes, view.edges ?? [], direction));
    }),

  applyLayout: (laid, from) => {
    const state = get();
    const view = getActiveSection(state.diagram);
    // Worked out for what was on screen: if that has changed since (an edit, another tab), it no longer fits.
    if (onSequenceTab(state.diagram) || view.nodes !== from) return false;
    set((current) => applyArrangement(current, view, laid));
    return true;
  },

  tidySelection: (direction) => {
    const state = get();
    const view = getActiveSection(state.diagram);
    if (onSequenceTab(state.diagram)) return false;
    const chosen = new Set(state.selectedNodeIds);
    const leading = view.nodes.filter((node) => chosen.has(node.id) && !hasAncestorIn(node, view.nodes, chosen));
    if (leading.length < 2) return false;
    const parent = leading[0].parentId;
    if (!leading.every((node) => node.parentId === parent)) return false;
    const leadingIds = new Set(leading.map((node) => node.id));
    // Laid out as if on a canvas of their own; positions stay relative to their container.
    const part = withDescendants(view.nodes, [...leadingIds]).map((node) => (leadingIds.has(node.id) ? { ...node, parentId: undefined } : node));
    const partIds = new Set(part.map((node) => node.id));
    const partEdges = (view.edges ?? []).filter((edge) => partIds.has(edge.source) && partIds.has(edge.target));
    const tidied = tidyLayout(part, partEdges, direction);
    const corner = (nodes: DiagramNode[]) => ({
      x: Math.min(...nodes.map((node) => node.position.x)),
      y: Math.min(...nodes.map((node) => node.position.y)),
    });
    const from = corner(leading);
    const to = corner(tidied.nodes.filter((node) => leadingIds.has(node.id)));
    const placed = new Map(
      tidied.nodes.map((node) => [
        node.id,
        leadingIds.has(node.id)
          ? { ...node, parentId: parent, position: { x: Math.round(node.position.x + from.x - to.x), y: Math.round(node.position.y + from.y - to.y) } }
          : node,
      ]),
    );
    if (!parent) for (const node of placed.values()) if (leadingIds.has(node.id)) delete (node as Partial<DiagramNode>).parentId;
    const edgesById = new Map(tidied.edges.map((edge) => [edge.id, edge]));
    let nodes = view.nodes.map((node) => placed.get(node.id) ?? node);
    if (parent) nodes = growContainerToFit(nodes, parent);
    nodes = keepLockedInPlace(view.nodes, nodes, state.diagram.layers);
    const edges = (view.edges ?? []).map((edge) => edgesById.get(edge.id) ?? edge);
    set((current) =>
      commit(current, mapActiveSectionFull(current.diagram, (section) => ({ ...section, nodes, ...(section.edges?.length ? { edges } : {}) }))),
    );
    return true;
  },

  setLocked: (ids, locked) =>
    set((state) => {
      const chosen = new Set(ids);
      const nodes = getActiveSection(state.diagram).nodes;
      if (!nodes.some((node) => chosen.has(node.id) && (node.locked === true) !== locked)) return state;
      return commit(
        state,
        mapActiveSection(state.diagram, (current) =>
          current.map((node) => {
            if (!chosen.has(node.id) || (node.locked === true) === locked) return node;
            if (locked) return { ...node, locked: true };
            const rest = { ...node };
            delete rest.locked;
            return rest;
          }),
        ),
      );
    }),

  addLayer: (name) => {
    const layers = get().diagram.layers ?? [];
    if (layers.length >= MAX_LAYERS) return null;
    const id = createId("layer");
    let label = (name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_LAYER_NAME);
    if (!label) {
      let index = layers.length + 1;
      while (layers.some((layer) => layer.name === `Layer ${index}`)) index += 1;
      label = `Layer ${index}`;
    }
    set((state) => commit(state, touch({ ...state.diagram, layers: [...(state.diagram.layers ?? []), { id, name: label }] })));
    return id;
  },

  updateLayer: (id, patch) =>
    set((state) => {
      const layers = state.diagram.layers ?? [];
      const layer = layers.find((candidate) => candidate.id === id);
      if (!layer) return state;
      const next: Layer = { ...layer };
      if (patch.name !== undefined) next.name = patch.name.replace(/\s+/g, " ").trimStart().slice(0, MAX_LAYER_NAME) || layer.name;
      for (const flag of ["hidden", "locked"] as const) {
        if (patch[flag] === true) next[flag] = true;
        else if (patch[flag] === false) delete next[flag];
      }
      if (JSON.stringify(next) === JSON.stringify(layer)) return state;
      const diagram = touch({ ...state.diagram, layers: layers.map((candidate) => (candidate.id === id ? next : candidate)) });
      // Shapes hidden by the layer can't stay selected.
      const hidden = next.hidden ? hiddenIds(getActiveSection(diagram).nodes, diagram.layers) : null;
      return {
        ...commit(state, diagram, patch.name !== undefined ? `layer-name:${id}` : undefined),
        ...(hidden ? { selectedNodeIds: state.selectedNodeIds.filter((selected) => !hidden.has(selected)) } : {}),
      };
    }),

  removeLayer: (id) =>
    set((state) => {
      const layers = state.diagram.layers ?? [];
      if (!layers.some((layer) => layer.id === id)) return state;
      const rest = layers.filter((layer) => layer.id !== id);
      const sections = mapEveryNode(state.diagram, (node) => {
        if (node.layer !== id) return node;
        const kept = { ...node };
        delete kept.layer;
        return kept;
      });
      const diagram: Diagram = { ...state.diagram, sections };
      if (rest.length) diagram.layers = rest;
      else delete diagram.layers;
      return commit(state, touch(diagram));
    }),

  setNodesLayer: (ids, layer) =>
    set((state) => {
      if (layer && !state.diagram.layers?.some((candidate) => candidate.id === layer)) return state;
      const chosen = new Set(ids);
      const nodes = getActiveSection(state.diagram).nodes;
      if (!nodes.some((node) => chosen.has(node.id) && node.layer !== layer)) return state;
      const diagram = mapActiveSection(state.diagram, (current) =>
        current.map((node) => {
          if (!chosen.has(node.id) || node.layer === layer) return node;
          if (layer) return { ...node, layer };
          const kept = { ...node };
          delete kept.layer;
          return kept;
        }),
      );
      const hidden = hiddenIds(getActiveSection(diagram).nodes, diagram.layers);
      return { ...commit(state, diagram), selectedNodeIds: state.selectedNodeIds.filter((selected) => !hidden.has(selected)) };
    }),

  setGuides: (guides, options) =>
    set((state) => {
      const tidy = (values: readonly number[] | undefined) => [...new Set((values ?? []).map((value) => Math.round(value)))].sort((a, b) => a - b);
      const x = tidy(guides.x);
      const y = tidy(guides.y);
      const next: CanvasGuides | undefined = x.length || y.length ? { ...(x.length ? { x } : {}), ...(y.length ? { y } : {}) } : undefined;
      const view = getActiveSection(state.diagram);
      if (JSON.stringify(next) === JSON.stringify(view.guides)) return state;
      return commit(
        state,
        mapActiveSectionFull(state.diagram, (section) => {
          const changed = { ...section };
          if (next) changed.guides = next;
          else delete changed.guides;
          return changed;
        }),
        options?.coalesceKey,
      );
    }),

  setSectionAlt: (alt) =>
    set((state) => {
      const view = getActiveSection(state.diagram);
      if (view.parent) return state;
      const value = alt.slice(0, 2000);
      if ((view.alt ?? "") === value) return state;
      return commit(
        state,
        mapActiveSectionFull(state.diagram, (section) => {
          const changed = { ...section };
          if (value.trim()) changed.alt = value;
          else delete changed.alt;
          return changed;
        }),
        `section-alt:${view.id}`,
      );
    }),

  addField: (name) => {
    const field = tidyFieldName(name);
    const fields = get().diagram.fields ?? [];
    if (!field || fields.length >= MAX_FIELDS || fieldNameTaken(field, fields)) return false;
    set((state) => commit(state, touch({ ...state.diagram, fields: [...(state.diagram.fields ?? []), field] })));
    return true;
  },

  renameField: (from, to) => {
    const field = tidyFieldName(to);
    const fields = get().diagram.fields ?? [];
    if (!fields.includes(from)) return false;
    if (field === from) return true;
    if (!field || fieldNameTaken(field, fields.filter((name) => name !== from))) return false;
    set((state) => {
      const sections = mapEveryNode(state.diagram, (node) => {
        if (node.data.kind === "text" || !node.data.fields || !(from in node.data.fields)) return node;
        const values = { ...node.data.fields, [field]: node.data.fields[from] };
        delete values[from];
        return { ...node, data: { ...node.data, fields: values } } as DiagramNode;
      });
      // A rule asking for the field asks for it under its new name.
      const rules = state.diagram.rules?.map((rule) =>
        rule.kind === "require-detail" && rule.detail === `field:${from}` ? { ...rule, detail: `field:${field}` as const } : rule,
      );
      return commit(state, touch({ ...state.diagram, sections, fields: (state.diagram.fields ?? []).map((name) => (name === from ? field : name)), ...(rules ? { rules } : {}) }));
    });
    return true;
  },

  removeField: (name) =>
    set((state) => {
      const fields = state.diagram.fields ?? [];
      if (!fields.includes(name)) return state;
      const sections = mapEveryNode(state.diagram, (node) => {
        if (node.data.kind === "text" || !node.data.fields || !(name in node.data.fields)) return node;
        const values = { ...node.data.fields };
        delete values[name];
        const data = { ...node.data, fields: Object.keys(values).length ? values : undefined };
        return { ...node, data } as DiagramNode;
      });
      const rest = fields.filter((field) => field !== name);
      const diagram: Diagram = { ...state.diagram, sections };
      if (rest.length) diagram.fields = rest;
      else delete diagram.fields;
      return commit(state, touch(diagram));
    }),

  showOnTab: (ids, sectionId) => {
    const state = get();
    const view = getActiveSection(state.diagram);
    const target = state.diagram.sections.find((section) => section.id === sectionId);
    if (!target || isSequenceSection(target) || (target.id === view.id && !view.parent) || onSequenceTab(state.diagram)) return { added: 0, already: 0 };
    const chosen = view.nodes.filter((node) => ids.includes(node.id) && node.type === "block");
    // Each chosen component's ref: the one it has, or a new one shared from now on.
    const refs = new Map(chosen.map((node) => [node.id, (node.data.kind === "block" && node.data.ref) || createId("ref")]));
    const shown = new Set(target.nodes.flatMap((node) => (node.data.kind === "block" && node.data.ref ? [node.data.ref] : [])));
    const placing = chosen.filter((node) => !shown.has(refs.get(node.id)!));
    if (!placing.length) return { added: 0, already: chosen.length };
    // Beside what the tab shows: to its right, top-aligned, each at the nearest free spot.
    const boxes = target.nodes.filter((node) => node.type !== "container").map((node) => boxOf(absolutePosition(node, target.nodes), node.size));
    const right = boxes.length ? Math.max(...boxes.map((box) => box.x + box.width)) + 80 : 0;
    const top = boxes.length ? Math.min(...boxes.map((box) => box.y)) : 0;
    const idMap = new Map<string, string>();
    const copies: DiagramNode[] = [];
    let y = top;
    for (const node of placing) {
      const at = freeSpot({ x: right, y }, node.size, [...boxes, ...copies.map((copy) => boxOf(copy.position, copy.size))]);
      const id = createId("block");
      idMap.set(node.id, id);
      const data = node.data as BlockNodeData;
      const copy = { ...node, id, position: { x: Math.round(at.x), y: Math.round(at.y) }, data: { ...data, containerId: null, ref: refs.get(node.id)! } } as DiagramNode;
      delete copy.parentId;
      delete copy.locked;
      delete copy.layer;
      // The internal design stays with the copy it was drawn in.
      if (copy.data.kind === "block") delete copy.data.detail;
      copies.push(copy);
      y = at.y + node.size.height + 24;
    }
    const sourceEdges = copyEdges(view.edges, idMap);
    const linkedView = (nodes: DiagramNode[]) => nodes.map((node) => (refs.has(node.id) && node.data.kind === "block" && node.data.ref !== refs.get(node.id) ? ({ ...node, data: { ...node.data, ref: refs.get(node.id)! } } as DiagramNode) : node));
    set((current) => {
      const linked = mapActiveSection(current.diagram, linkedView);
      const sections = linked.sections.map((section) =>
        section.id === sectionId
          ? { ...section, nodes: [...section.nodes, ...copies], ...(sourceEdges.length ? { edges: [...(section.edges ?? []), ...sourceEdges] } : {}) }
          : section,
      );
      return commit(current, touch({ ...linked, sections }));
    });
    return { added: placing.length, already: chosen.length - placing.length };
  },

  unlinkNodes: (ids) =>
    set((state) => {
      const chosen = new Set(ids);
      const view = getActiveSection(state.diagram);
      if (!view.nodes.some((node) => chosen.has(node.id) && node.data.kind === "block" && node.data.ref)) return state;
      const unlinked = mapActiveSection(state.diagram, (nodes) => nodes.map((node) => (chosen.has(node.id) ? unlinkedCopy(node) : node)));
      return commit(state, touch(dropLonelyRefs(unlinked)));
    }),

  addRule: (rule) => {
    const rules = get().diagram.rules ?? [];
    if (rules.length >= MAX_RULES) return false;
    set((state) => commit(state, touch({ ...state.diagram, rules: [...rules, rule] })));
    return true;
  },

  updateRule: (rule) =>
    set((state) => {
      const rules = state.diagram.rules ?? [];
      if (!rules.some((candidate) => candidate.id === rule.id)) return state;
      return commit(state, touch({ ...state.diagram, rules: rules.map((candidate) => (candidate.id === rule.id ? rule : candidate)) }), `rule:${rule.id}`);
    }),

  removeRule: (id) =>
    set((state) => {
      const rest = (state.diagram.rules ?? []).filter((rule) => rule.id !== id);
      if (rest.length === (state.diagram.rules ?? []).length) return state;
      const diagram: Diagram = { ...state.diagram, rules: rest };
      if (!rest.length) delete diagram.rules;
      return commit(state, touch(diagram));
    }),

  setNodeField: (ids, name, value) =>
    set((state) => {
      if (!state.diagram.fields?.includes(name)) return state;
      const chosen = new Set(ids);
      const kept = value.slice(0, MAX_FIELD_VALUE);
      return commit(
        state,
        mapActiveSection(state.diagram, (nodes) =>
          nodes.map((node) => {
            if (!chosen.has(node.id) || node.data.kind === "text") return node;
            const values = { ...node.data.fields };
            if (kept.trim()) values[name] = kept;
            else delete values[name];
            const data = { ...node.data, fields: Object.keys(values).length ? values : undefined };
            return { ...node, data } as DiagramNode;
          }),
        ),
        `field:${[...chosen].sort().join(",")}:${name}`,
      );
    }),

  fillFieldsFromCsv: (text) => {
    const result = fillFromCsv(get().diagram, text);
    if (result.diagram !== get().diagram) set((state) => commit(state, touch(result.diagram)));
    return result;
  },

  setNumberConnections: (show) =>
    set((state) =>
      (state.diagram.numberConnections ?? false) === show
        ? state
        : commit(state, touch({ ...state.diagram, numberConnections: show || undefined })),
    ),

  numberConnectionsInFlowOrder: () =>
    set((state) => {
      const view = getActiveSection(state.diagram);
      if (onSequenceTab(state.diagram) || !view.edges?.length) return state;
      const numbered = numberInFlowOrder(view.nodes, view.edges);
      return commit(
        state,
        touch({
          ...mapActiveSectionFull(state.diagram, (section) => ({ ...section, edges: numbered })),
          numberConnections: true,
        }),
      );
    }),

  // Switching tabs is navigation, not an edit, so it isn't recorded. It also leaves any internal design.
  setActiveSection: (id) =>
    set((state) =>
      state.diagram.sections.some((section) => section.id === id)
        ? {
            diagram: { ...state.diagram, activeSectionId: id, activeDetailId: undefined },
            selectedNodeIds: [],
            selectedEdgeId: null,
          }
        : state,
    ),

  openDetail: (componentId) =>
    set((state) => {
      const view = getActiveSection(state.diagram);
      const component = view.nodes.find((node) => node.id === componentId);
      if (view.parent || component?.type !== "block") return state;
      return { diagram: { ...state.diagram, activeDetailId: componentId }, selectedNodeIds: [], selectedEdgeId: null };
    }),

  closeDetail: () =>
    set((state) => {
      const { parent } = getActiveSection(state.diagram);
      return {
        diagram: { ...state.diagram, activeDetailId: undefined },
        selectedNodeIds: parent ? [parent.component.id] : [],
        selectedEdgeId: null,
      };
    }),

  addL1Context: () => {
    const view = getActiveSection(get().diagram);
    if (!view.parent) return 0;
    const { nodes, added } = withL1Context(view.nodes, l1Neighbours(view.parent.section, view.parent.component, view.nodes));
    if (!added.length) return 0;
    set((state) => ({
      ...commit(state, mapActiveSection(state.diagram, () => nodes)),
      selectedNodeIds: added,
      selectedEdgeId: null,
    }));
    return added.length;
  },

  addSection: (name, kind) =>
    set((state) => {
      const fallback = kind === "sequence" ? "Sequence" : "Section";
      const section = createBlankSection(name ?? `${fallback} ${state.diagram.sections.length + 1}`, kind);
      return {
        ...commit(
          state,
          touch({
            ...state.diagram,
            sections: [...state.diagram.sections, section],
            activeSectionId: section.id,
            activeDetailId: undefined,
          }),
        ),
        selectedNodeIds: [],
        selectedEdgeId: null,
      };
    }),

  renameSection: (id, name) =>
    set((state) =>
      state.diagram.sections.find((section) => section.id === id)?.name === name
        ? state
        : commit(
            state,
            touch({
              ...state.diagram,
              sections: state.diagram.sections.map((section) =>
                section.id === id ? { ...section, name } : section,
              ),
            }),
          ),
    ),

  deleteSection: (id) =>
    set((state) => {
      const { sections, activeSectionId } = state.diagram;
      if (sections.length <= 1) return state;
      const index = sections.findIndex((section) => section.id === id);
      if (index === -1) return state;
      const remaining = sections.filter((section) => section.id !== id);
      const nextActive =
        activeSectionId === id ? remaining[Math.min(index, remaining.length - 1)].id : activeSectionId;
      return {
        ...commit(
          state,
          touch({
            ...state.diagram,
            sections: remaining,
            activeSectionId: nextActive,
            activeDetailId: activeSectionId === id ? undefined : state.diagram.activeDetailId,
          }),
        ),
        selectedNodeIds: activeSectionId === id ? [] : state.selectedNodeIds,
        selectedEdgeId: activeSectionId === id ? null : state.selectedEdgeId,
      };
    }),

  duplicateSection: (id) =>
    set((state) => {
      const source = state.diagram.sections.find((section) => section.id === id);
      if (!source) return state;
      const idMap = new Map(source.nodes.map((node) => [node.id, createId(node.type)]));
      const copy = {
        id: createId("section"),
        name: `${source.name} copy`,
        // A duplicated tab is a variant (Target from Current): its components change on their own.
        nodes: source.nodes.map((node) => unlinkedCopy({
          ...node,
          id: idMap.get(node.id)!,
          parentId: node.parentId ? idMap.get(node.parentId) : undefined,
          data:
            node.data.kind === "block"
              ? { ...node.data, containerId: node.data.containerId ? (idMap.get(node.data.containerId) ?? null) : null }
              : { ...node.data },
        } as DiagramNode)),
        ...(source.edges?.length ? { edges: copyEdges(source.edges, idMap) } : {}),
        // Ids only need to be unique within a tab, so a sequence is copied as it is.
        ...(source.kind ? { kind: source.kind } : {}),
        ...(source.sequence ? { sequence: source.sequence } : {}),
      };
      const index = state.diagram.sections.findIndex((section) => section.id === id);
      const sections = [...state.diagram.sections];
      sections.splice(index + 1, 0, copy);
      return {
        ...commit(state, touch({ ...state.diagram, sections, activeSectionId: copy.id, activeDetailId: undefined })),
        selectedNodeIds: [],
        selectedEdgeId: null,
      };
    }),

  updateSequence: (fn, coalesceKey) =>
    set((state) => {
      const view = getActiveSection(state.diagram);
      if (!view.sequence) return state;
      const sequence = fn(view.sequence);
      if (sequence === view.sequence) return state;
      return commit(state, mapActiveSectionFull(state.diagram, (section) => ({ ...section, sequence })), coalesceKey);
    }),

  addImportedSections: (imported, legend, extras) =>
    set((state) => {
      if (!imported.length) return state;
      const known = new Set(state.diagram.legend.map((entry) => entry.key));
      const merged = mergeImportExtras(state.diagram, { sections: imported, ...extras });
      const sections = merged.sections;
      return {
        ...commit(
          state,
          touch({
            ...state.diagram,
            ...(merged.layers ? { layers: merged.layers } : {}),
            ...(merged.fields ? { fields: merged.fields } : {}),
            legend: [...state.diagram.legend, ...legend.filter((entry) => !known.has(entry.key))],
            sections: [...state.diagram.sections, ...sections],
            activeSectionId: sections[0].id,
            activeDetailId: undefined,
          }),
        ),
        selectedNodeIds: [],
        selectedEdgeId: null,
      };
    }),

  // Keyed by field so dragging the colour picker undoes as one step.
  updateContainerStyle: (id, patch) =>
    set((state) =>
      commit(
        state,
        mapActiveSection(state.diagram, (nodes) => restyleContainer(nodes, id, patch)),
        `style:${id}:${Object.keys(patch).sort().join(",")}`,
      ),
    ),

  updateLegendEntry: (key, patch) =>
    set((state) =>
      commit(
        state,
        touch({
          ...state.diagram,
          legend: state.diagram.legend.map((entry) =>
            entry.key === key ? { ...entry, ...patch } : entry,
          ),
        }),
        `legend:${key}:${Object.keys(patch).join(",")}`,
      ),
    ),

  addLegendEntries: (entries) => {
    const known = new Set(get().diagram.legend.map((entry) => entry.label.trim().toLowerCase()));
    const fresh = entries
      .filter((entry) => {
        const name = entry.label.trim().toLowerCase();
        if (known.has(name)) return false;
        known.add(name);
        return true;
      })
      .map((entry) => ({ key: createId("legend"), label: entry.label, color: entry.color }));
    if (fresh.length) {
      set((state) => commit(state, touch({ ...state.diagram, legend: [...state.diagram.legend, ...fresh] })));
    }
    return fresh.length;
  },

  addLegendEntry: () => {
    const key = createId("legend");
    set((state) => {
      const { legend } = state.diagram;
      const color = nextLegendColor(legend.map((entry) => entry.color));
      return commit(
        state,
        touch({
          ...state.diagram,
          legend: [...legend, { key, label: "New category", color }],
        }),
      );
    });
    return key;
  },

  // Nodes in every section (and internal design) that used the removed entry move to the replacement in the
  // same undo step, or become unassigned.
  removeLegendEntry: (key, replacement) =>
    set((state) => {
      const { legend } = state.diagram;
      const into = replacement !== key && legend.some((entry) => entry.key === replacement) ? replacement : undefined;
      return commit(
        state,
        touch({
          ...state.diagram,
          legend: legend.filter((entry) => entry.key !== key),
          sections: mapEveryNode(state.diagram, (node) =>
            node.data.colorKey === key ? { ...node, data: { ...node.data, colorKey: into } } : node,
          ).map((section) =>
            section.sequence
              ? {
                  ...section,
                  sequence: {
                    ...section.sequence,
                    participants: section.sequence.participants.map((participant) =>
                      participant.colorKey === key ? { ...participant, colorKey: into } : participant,
                    ),
                  },
                }
              : section,
          ),
        }),
      );
    }),

  moveLegendEntry: (key, index) =>
    set((state) => {
      const { legend } = state.diagram;
      const from = legend.findIndex((entry) => entry.key === key);
      const to = Math.max(0, Math.min(legend.length - 1, index));
      if (from === -1 || from === to) return state;
      const next = [...legend];
      next.splice(to, 0, ...next.splice(from, 1));
      return commit(state, touch({ ...state.diagram, legend: next }));
    }),
}));

/** What the canvas shows: a tab, or (with `parent` set) the internal design of one of its components. */
export interface ActiveView extends DiagramSection {
  parent?: { section: DiagramSection; component: DiagramNode };
}

const NO_NODES: DiagramNode[] = [];
/** One view object per component and tab version, so store selectors get a stable value back. */
const detailViews = new WeakMap<DiagramNode, ActiveView>();

/**
 * The view on screen. Edits made through the store apply to it, so every editing action works the same
 * on a tab (L0/L1) and inside a component's internal design (L2).
 */
export function getActiveSection(diagram: Diagram): ActiveView {
  const section = diagram.sections.find((candidate) => candidate.id === diagram.activeSectionId) ?? diagram.sections[0];
  const component = diagram.activeDetailId
    ? section.nodes.find((node) => node.id === diagram.activeDetailId && node.type === "block")
    : undefined;
  if (!component || component.data.kind !== "block") return section;
  const cached = detailViews.get(component);
  if (cached?.parent?.section === section) return cached;
  const view: ActiveView = {
    id: `${section.id}/${component.id}`,
    name: component.data.label,
    nodes: component.data.detail?.nodes ?? NO_NODES,
    edges: component.data.detail?.edges,
    ...(component.data.detail?.guides ? { guides: component.data.detail.guides } : {}),
    parent: { section, component },
  };
  detailViews.set(component, view);
  return view;
}

/** Every node in the diagram, including those inside internal designs. */
export function everyNode(diagram: Diagram): DiagramNode[] {
  return diagram.sections.flatMap((section) =>
    section.nodes.flatMap((node) => [node, ...(node.data.kind === "block" ? (node.data.detail?.nodes ?? []) : [])]),
  );
}

/** Components in a section that have an internal design. */
export function componentsWithDetail(section: DiagramSection): DiagramNode[] {
  return section.nodes.filter((node) => node.data.kind === "block" && !!node.data.detail?.nodes.length);
}
