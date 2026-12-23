import type { LabelPlace, Position, Size } from "../types";

/**
 * Where a component's name goes (Visio's text block): one of nine places inside the shape or beside any of its
 * sides, then moved by an offset. Keeping the nearest place, not just a distance from the middle, means the name
 * stays at its corner or side when the box is resized.
 */

/** Between the shape's side and a name beside it: clear of the connection dots. */
export const LABEL_GAP = 8;
/** Between the shape's side and a name inside it, against that side. */
export const LABEL_PAD = 4;
/** The widest a name beside a shape gets before it wraps (above or below: the shape's own width, if that's more). */
export const OUTSIDE_LABEL_WIDTH = 200;

type Along = "start" | "middle" | "end";
type OutsideSide = "top" | "right" | "bottom" | "left";

interface PlaceInfo {
  value: LabelPlace;
  label: string;
  /** Inside: where it is across and down the shape. */
  x: Along;
  y: Along;
  /** Set when it's beside the shape. */
  outside?: OutsideSide;
}

/** The middle comes first, so it wins when places are equally near (a name as wide as its box). */
export const LABEL_PLACES: PlaceInfo[] = [
  { value: "center", label: "Middle", x: "middle", y: "middle" },
  { value: "top", label: "Top", x: "middle", y: "start" },
  { value: "bottom", label: "Bottom", x: "middle", y: "end" },
  { value: "left", label: "Left", x: "start", y: "middle" },
  { value: "right", label: "Right", x: "end", y: "middle" },
  { value: "top-left", label: "Top left", x: "start", y: "start" },
  { value: "top-right", label: "Top right", x: "end", y: "start" },
  { value: "bottom-left", label: "Bottom left", x: "start", y: "end" },
  { value: "bottom-right", label: "Bottom right", x: "end", y: "end" },
  { value: "outside-top", label: "Above the shape", x: "middle", y: "start", outside: "top" },
  { value: "outside-bottom", label: "Below the shape", x: "middle", y: "end", outside: "bottom" },
  { value: "outside-left", label: "Left of the shape", x: "start", y: "middle", outside: "left" },
  { value: "outside-right", label: "Right of the shape", x: "end", y: "middle", outside: "right" },
];

const BY_VALUE = new Map(LABEL_PLACES.map((place) => [place.value, place]));

export const labelPlaceInfo = (place: LabelPlace | undefined): PlaceInfo => BY_VALUE.get(place ?? "center") ?? LABEL_PLACES[0];

/**
 * The middle of a name of size `label` at a place, from the shape's top left corner. `padX` is how far in from the
 * left and right the shape keeps its text (a diamond's corners).
 */
export function labelCentre(place: LabelPlace | undefined, box: Size, label: Size, padX = LABEL_PAD): Position {
  const { x, y, outside } = labelPlaceInfo(place);
  const middle = { x: box.width / 2, y: box.height / 2 };
  if (outside === "top") return { x: middle.x, y: -LABEL_GAP - label.height / 2 };
  if (outside === "bottom") return { x: middle.x, y: box.height + LABEL_GAP + label.height / 2 };
  if (outside === "left") return { x: -LABEL_GAP - label.width / 2, y: middle.y };
  if (outside === "right") return { x: box.width + LABEL_GAP + label.width / 2, y: middle.y };
  return {
    x: x === "start" ? padX + label.width / 2 : x === "end" ? box.width - padX - label.width / 2 : middle.x,
    y: y === "start" ? LABEL_PAD + label.height / 2 : y === "end" ? box.height - LABEL_PAD - label.height / 2 : middle.y,
  };
}

/** The side of the shape a point is beyond (the one it's farthest past), if it's outside. */
function sideBeyond(point: Position, box: Size): OutsideSide | undefined {
  const past: [OutsideSide, number][] = [
    ["top", -point.y],
    ["bottom", point.y - box.height],
    ["left", -point.x],
    ["right", point.x - box.width],
  ];
  const [side, distance] = past.reduce((best, next) => (next[1] > best[1] ? next : best));
  return distance > 0 ? side : undefined;
}

/**
 * The place and offset for a name whose middle was put at `centre`: beside the side it's beyond, else the nearest
 * place inside. Within `snap` of a place, on each axis, it goes exactly there. The middle and no offset are the
 * usual look, so they're undefined.
 */
export function placeLabelAt(
  centre: Position,
  box: Size,
  label: Size,
  { padX = LABEL_PAD, snap = 0 }: { padX?: number; snap?: number } = {},
): { labelPlace: LabelPlace | undefined; labelOffset: Position | undefined } {
  const side = sideBeyond(centre, box);
  let place: LabelPlace = "center";
  let nearest = Infinity;
  for (const candidate of LABEL_PLACES) {
    if (candidate.outside !== side) continue;
    const at = labelCentre(candidate.value, box, label, padX);
    const distance = Math.hypot(centre.x - at.x, centre.y - at.y);
    if (distance < nearest) {
      nearest = distance;
      place = candidate.value;
    }
  }
  const at = labelCentre(place, box, label, padX);
  const settle = (distance: number) => (Math.abs(distance) <= snap ? 0 : Math.round(distance));
  const offset = { x: settle(centre.x - at.x), y: settle(centre.y - at.y) };
  return {
    labelPlace: place === "center" ? undefined : place,
    labelOffset: offset.x || offset.y ? offset : undefined,
  };
}
