import type { Rect } from "@/lib/diagram/layout/avoid";
import type { ConnectionSide } from "@/lib/diagram/types";
import type { FlowNode } from "@/lib/diagram/layout/flowAdapter";

/**
 * Each component's box on the canvas, in canvas coordinates, worked out once per change of the nodes and shared by
 * every connection (lines go around them, snap to their middles, and don't take presses over them).
 */
const boxCache = new WeakMap<FlowNode[], Map<string, Rect>>();

export function componentBoxes(nodes: FlowNode[]): Map<string, Rect> {
  const known = boxCache.get(nodes);
  if (known) return known;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const boxes = new Map<string, Rect>();
  for (const node of nodes) {
    if (node.type !== "block") continue;
    let { x, y } = node.position;
    const seen = new Set([node.id]);
    for (let parent = node.parentId ? byId.get(node.parentId) : undefined; parent && !seen.has(parent.id); parent = parent.parentId ? byId.get(parent.parentId) : undefined) {
      seen.add(parent.id);
      x += parent.position.x;
      y += parent.position.y;
    }
    boxes.set(node.id, { x, y, width: node.width ?? node.measured?.width ?? 0, height: node.height ?? node.measured?.height ?? 0 });
  }
  boxCache.set(nodes, boxes);
  return boxes;
}

/**
 * How far around the box between a line's ends a component can be and still matter to the line: the router looks
 * 400 px around it (`routeAround`), plus room for the runs out of the boxes and lines drawn side by side.
 */
export const NEAR_LINE = 440;

/**
 * The boxes of components near a line (inside `area`), other than `skip`, as a string, so a line can watch only
 * the components that can change its route: it redraws when one of those moves, not when any component does.
 * Read back with `readBoxes`.
 */
export function boxesNear(nodes: FlowNode[], area: { left: number; top: number; right: number; bottom: number }, skip: readonly (string | null)[]): string {
  // React Flow runs this for every line on every change to its store, most of which don't touch the nodes: answers
  // are kept per nodes array, and boxes are found through a grid rather than by looking at every one.
  let answers = nearCache.get(nodes);
  if (!answers) {
    answers = new Map();
    nearCache.set(nodes, answers);
  }
  const question = `${area.left},${area.top},${area.right},${area.bottom},${skip.join(",")}`;
  const known = answers.get(question);
  if (known !== undefined) return known;
  const grid = gridOf(nodes);
  const found = new Set<string>();
  for (let column = Math.floor(area.left / CELL); column <= Math.floor(area.right / CELL); column++) {
    for (let row = Math.floor(area.top / CELL); row <= Math.floor(area.bottom / CELL); row++) {
      for (const id of grid.cells.get(`${column},${row}`) ?? []) found.add(id);
    }
  }
  let key = "";
  // In the boxes' own order, so the same boxes always give the same string.
  for (const [id, box] of grid.boxes) {
    if (!found.has(id) || skip.includes(id)) continue;
    if (box.x > area.right || box.x + box.width < area.left || box.y > area.bottom || box.y + box.height < area.top) continue;
    key += `${box.x},${box.y},${box.width},${box.height};`;
  }
  answers.set(question, key);
  return key;
}

/** The grid's cell size, in canvas pixels: about a line's reach, so a line's area covers a handful of cells. */
const CELL = 400;
const nearCache = new WeakMap<FlowNode[], Map<string, string>>();
const gridCache = new WeakMap<FlowNode[], { boxes: Map<string, Rect>; cells: Map<string, string[]> }>();

function gridOf(nodes: FlowNode[]) {
  let grid = gridCache.get(nodes);
  if (grid) return grid;
  const boxes = componentBoxes(nodes);
  const cells = new Map<string, string[]>();
  for (const [id, box] of boxes) {
    for (let column = Math.floor(box.x / CELL); column <= Math.floor((box.x + box.width) / CELL); column++) {
      for (let row = Math.floor(box.y / CELL); row <= Math.floor((box.y + box.height) / CELL); row++) {
        const cell = `${column},${row}`;
        const list = cells.get(cell);
        if (list) list.push(id);
        else cells.set(cell, [id]);
      }
    }
  }
  grid = { boxes, cells };
  gridCache.set(nodes, grid);
  return grid;
}

export function readBoxes(key: string): Rect[] {
  if (!key) return [];
  return key
    .slice(0, -1)
    .split(";")
    .map((part) => {
      const [x, y, width, height] = part.split(",").map(Number);
      return { x, y, width, height };
    });
}

/**
 * The outline of every component's box as one SVG path, inside a huge rectangle: with the even-odd rule, a clip path
 * that leaves holes where the boxes are (`GrabHoles`).
 */
export function holesPath(nodes: FlowNode[]): string {
  let d = "M -1e7,-1e7 H 1e7 V 1e7 H -1e7 Z";
  for (const box of componentBoxes(nodes).values()) d += ` M ${box.x},${box.y} h ${box.width} v ${box.height} h ${-box.width} Z`;
  return d;
}

/**
 * The component nearest `from`'s box in direction `side` (for moving a line's end there from the keyboard): first
 * among those within 45° of that way, else any on that side; never `fixed` (the line's other end).
 */
export function nextComponent(boxes: ReadonlyMap<string, Rect>, from: string, fixed: string, side: ConnectionSide): string | null {
  const start = boxes.get(from);
  if (!start) return null;
  const centre = (box: Rect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  const origin = centre(start);
  const way = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } }[side];
  let best: { id: string; score: number; inCone: boolean } | null = null;
  for (const [id, box] of boxes) {
    if (id === from || id === fixed) continue;
    const at = centre(box);
    const ahead = (at.x - origin.x) * way.x + (at.y - origin.y) * way.y;
    const aside = Math.abs((at.x - origin.x) * way.y - (at.y - origin.y) * way.x);
    if (ahead <= 0) continue;
    const inCone = aside <= ahead;
    const score = ahead + 2 * aside;
    if (!best || (inCone && !best.inCone) || (inCone === best.inCone && score < best.score)) best = { id, score, inCone };
  }
  return best?.id ?? null;
}
