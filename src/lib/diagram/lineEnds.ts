import type { ConnectionArrowhead, ConnectionDirection, DiagramEdge, LineEndMark } from "./types";

/**
 * The marks a line can end in, as Visio's line ends: arrows, UML's hollow triangle and diamonds, a circle, and the
 * crow's foot (information engineering) marks for data models. Each is drawn pointing right with its tip at (0, 0),
 * where the line meets the box; the line comes in from the left. `orient="auto-start-reverse"` turns the start one round.
 */
export interface LineEndInfo {
  mark: LineEndMark;
  label: string;
  /** Which group it's listed under. */
  group: "Arrows" | "UML" | "Crow's foot";
}

export const LINE_ENDS: LineEndInfo[] = [
  { mark: "none", label: "None", group: "Arrows" },
  { mark: "arrow", label: "Arrow", group: "Arrows" },
  { mark: "open", label: "Open arrow", group: "Arrows" },
  { mark: "circle", label: "Circle", group: "Arrows" },
  { mark: "hollow", label: "Hollow triangle (inherits)", group: "UML" },
  { mark: "diamond-open", label: "Hollow diamond (aggregation)", group: "UML" },
  { mark: "diamond", label: "Filled diamond (composition)", group: "UML" },
  { mark: "one", label: "One", group: "Crow's foot" },
  { mark: "only-one", label: "One and only one", group: "Crow's foot" },
  { mark: "zero-one", label: "Zero or one", group: "Crow's foot" },
  { mark: "many", label: "Many", group: "Crow's foot" },
  { mark: "one-many", label: "One or many", group: "Crow's foot" },
  { mark: "zero-many", label: "Zero or many", group: "Crow's foot" },
];

export function lineEndLabel(mark: LineEndMark): string {
  return LINE_ENDS.find((info) => info.mark === mark)?.label ?? mark;
}

function arrowOf(arrowhead: ConnectionArrowhead | undefined): LineEndMark {
  return arrowhead === "open" ? "open" : "arrow";
}

/** What's drawn at each end: the end's own mark, else what `direction` and `arrowhead` say. */
export function lineEnds(edge: Pick<DiagramEdge, "direction" | "arrowhead" | "startMark" | "endMark">): { start: LineEndMark; end: LineEndMark } {
  const direction: ConnectionDirection = edge.direction ?? "forward";
  return {
    start: edge.startMark ?? (direction === "both" ? arrowOf(edge.arrowhead) : "none"),
    end: edge.endMark ?? (direction === "none" ? "none" : arrowOf(edge.arrowhead)),
  };
}

/**
 * The patch that sets one end's mark, folding back into `direction` and `arrowhead` when the result is something
 * they say (so a plain arrow stays a plain arrow in files, exports and the Arrows buttons).
 */
export function withLineEnd(
  edge: Pick<DiagramEdge, "direction" | "arrowhead" | "startMark" | "endMark">,
  which: "start" | "end",
  mark: LineEndMark,
): Partial<DiagramEdge> {
  const ends = { ...lineEnds(edge), [which]: mark };
  const plain = (value: LineEndMark) => value === "none" || value === "arrow" || value === "open";
  const sameHead = ends.start === "none" || ends.end === "none" || ends.start === ends.end;
  if (plain(ends.start) && plain(ends.end) && sameHead && !(ends.start !== "none" && ends.end === "none")) {
    const head = ends.end !== "none" ? ends.end : ends.start;
    return {
      startMark: undefined,
      endMark: undefined,
      direction: ends.end === "none" ? "none" : ends.start === "none" ? "forward" : "both",
      arrowhead: head === "open" ? "open" : undefined,
    };
  }
  return { startMark: ends.start, endMark: ends.end };
}

/** Whether React Flow's own markers draw it (filled and open arrows), so lines that had them look as they did. */
export function isBuiltInMark(mark: LineEndMark): boolean {
  return mark === "arrow" || mark === "open" || mark === "none";
}

export interface MarkShape {
  /** SVG path data, tip at (0, 0) pointing right, in a 16 px marker. */
  d: string;
  /** "line": filled with the line's colour; "paper": filled with the canvas colour (hollow); "none": stroked only. */
  fill: "line" | "paper" | "none";
}

const BAR = (x: number) => `M${x} -7V7`;
const CIRCLE = (cx: number, r = 4) => `M${cx - r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const FOOT = "M0 -7L-12 0L0 7";

/** How a mark is drawn. */
export function markShapes(mark: LineEndMark): MarkShape[] {
  switch (mark) {
    case "arrow":
      return [{ d: "M0 0L-14 -6L-14 6Z", fill: "line" }];
    case "open":
      return [{ d: "M-12 -6L0 0L-12 6", fill: "none" }];
    case "hollow":
      return [{ d: "M0 0L-15 -8L-15 8Z", fill: "paper" }];
    case "diamond":
      return [{ d: "M0 0L-9 -6L-18 0L-9 6Z", fill: "line" }];
    case "diamond-open":
      return [{ d: "M0 0L-9 -6L-18 0L-9 6Z", fill: "paper" }];
    case "circle":
      return [{ d: CIRCLE(-5, 5), fill: "paper" }];
    case "one":
      return [{ d: BAR(-8), fill: "none" }];
    case "only-one":
      return [{ d: `${BAR(-7)}${BAR(-12)}`, fill: "none" }];
    case "zero-one":
      return [
        { d: BAR(-7), fill: "none" },
        { d: CIRCLE(-16), fill: "paper" },
      ];
    case "many":
      return [{ d: FOOT, fill: "none" }];
    case "one-many":
      return [{ d: `${FOOT}${BAR(-15)}`, fill: "none" }];
    case "zero-many":
      return [
        { d: FOOT, fill: "none" },
        { d: CIRCLE(-18), fill: "paper" },
      ];
    default:
      return [];
  }
}
