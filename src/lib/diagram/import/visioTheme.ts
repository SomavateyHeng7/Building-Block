import { parseXml, type XmlElement } from "./xml";

/**
 * A Visio theme (the drawing's `visio/theme/theme*.xml`), enough to give a shape whose fill is "Themed" the colour
 * Visio paints it. As Visio (and draw.io's Visio import, whose reading this follows) does it:
 *
 * - `QuickStyleFillColor` picks the base colour: 0 dark, 1 light, 2–7 accents 1–6, 8 the background, and 100–106
 *   (or 200–206) one of the colours of the page's variant (`VariationColorIndex`).
 * - `QuickStyleFillMatrix` picks how it's painted: 1–6 one of the theme's fill styles, 100–103 the variant's
 *   (`VariationStyleIndex`); a fill style is a colour with tint, shade and lightness changes. A gradient is taken as
 *   its first colour.
 *
 * Which theme a page uses is its `ThemeIndex`, matched to a theme's scheme number. A drawing with no theme, or a
 * shape whose page names none, has no theme colour: the caller falls back to white, as Visio does.
 */

export interface VisioTheme {
  /** Its scheme number, which a page's `ThemeIndex` names. */
  index: number;
  colors: Map<string, string>;
  background?: string;
  /** Each variant's seven colours. */
  variantColors: string[][];
  /** Each variant's four fill style numbers (1-based into `fillStyles`). */
  variantFills: number[][];
  /** Variants marked monotone use their own colour whatever the shape asks for. */
  monotone: boolean[];
  fillStyles: (FillStyle | null)[];
}

/** A colour from the theme, with the changes (tint, shade…) applied to it. */
interface ThemeColor {
  /** A fixed colour, a scheme colour (accent1…), or "phClr": whatever colour the style is applied to. */
  base: { hex: string } | { scheme: string } | { placeholder: true };
  changes: [string, number][];
}

type FillStyle = { kind: "solid"; color: ThemeColor } | { kind: "none" };

const local = (element: XmlElement) => element.name.slice(element.name.indexOf(":") + 1);
const firstChild = (element: XmlElement, name: string) => element.children.find((child) => local(child) === name);

/** Every descendant with this local name (any prefix), in document order. */
function descendants(element: XmlElement, name: string): XmlElement[] {
  const found: XmlElement[] = [];
  const stack = [...element.children].reverse();
  while (stack.length) {
    const child = stack.pop()!;
    if (local(child) === name) found.push(child);
    for (let index = child.children.length - 1; index >= 0; index--) stack.push(child.children[index]);
  }
  return found;
}

function readColor(element: XmlElement | undefined): ThemeColor | null {
  if (!element) return null;
  const name = local(element);
  const attrs = element.attributes;
  let base: ThemeColor["base"] | null = null;
  if (name === "srgbClr" && /^[0-9a-f]{6}$/i.test(attrs.val ?? "")) base = { hex: `#${attrs.val.toLowerCase()}` };
  else if (name === "sysClr" && /^[0-9a-f]{6}$/i.test(attrs.lastClr ?? "")) base = { hex: `#${attrs.lastClr.toLowerCase()}` };
  else if (name === "sysClr") base = { hex: attrs.val === "window" ? "#ffffff" : "#000000" };
  else if (name === "schemeClr") base = attrs.val === "phClr" ? { placeholder: true } : { scheme: attrs.val ?? "" };
  if (!base) return null;
  const changes: [string, number][] = [];
  for (const change of element.children) {
    const value = Number(change.attributes.val);
    if (Number.isFinite(value)) changes.push([local(change), value / 1000]);
  }
  return { base, changes };
}

function readFill(element: XmlElement): FillStyle | null {
  const name = local(element);
  if (name === "noFill") return { kind: "none" };
  if (name === "solidFill") {
    const color = readColor(element.children[0]);
    return color ? { kind: "solid", color } : null;
  }
  if (name === "gradFill") {
    // A gradient is taken as its first stop's colour: there are no gradients here.
    const stop = descendants(element, "gs")[0];
    const color = readColor(stop?.children[0]);
    return color ? { kind: "solid", color } : null;
  }
  return null;
}

/** Reads one theme part; null if it isn't one. */
export function parseVisioTheme(text: string): VisioTheme | null {
  let root: XmlElement;
  try {
    root = parseXml(text);
  } catch {
    return null;
  }
  const scheme = descendants(root, "clrScheme")[0];
  if (!scheme) return null;
  // The scheme's own colours are fixed (srgbClr, sysClr), never other scheme colours.
  const colors = new Map<string, string>();
  for (const child of scheme.children) {
    const color = local(child) === "extLst" ? null : readColor(child.children[0]);
    if (color && "hex" in color.base) colors.set(local(child), applyChanges(color.base.hex, color.changes));
  }
  const fixed = (element: XmlElement | undefined) => {
    const color = readColor(element);
    if (!color) return undefined;
    if ("hex" in color.base) return applyChanges(color.base.hex, color.changes);
    if ("scheme" in color.base) {
      const base = colors.get(color.base.scheme);
      return base ? applyChanges(base, color.changes) : undefined;
    }
    return undefined;
  };
  const schemeId = descendants(root, "schemeID")[0];
  const index = Number(schemeId?.attributes.schemeEnum);
  const background = fixed(descendants(root, "bkgnd")[0]?.children[0]);
  const variantColors = descendants(root, "variationClrScheme").map((variant) =>
    Array.from({ length: 7 }, (_, at) => fixed(firstChild(variant, `varColor${at + 1}`)?.children[0]) ?? ""),
  );
  const monotone = descendants(root, "variationClrScheme").map((variant) => variant.attributes.monotone === "1" || variant.attributes.monotone === "true");
  const variantFills = descendants(root, "variationStyleScheme").map((variant) =>
    descendants(variant, "varStyle").map((style) => Number(style.attributes.fillIdx) || 0),
  );
  const formats = descendants(root, "fmtScheme")[0];
  const fillList = formats ? firstChild(formats, "fillStyleLst") : undefined;
  const fillStyles = fillList ? fillList.children.map(readFill) : [];
  return { index: Number.isFinite(index) ? index : 0, colors, ...(background ? { background } : {}), variantColors, variantFills, monotone, fillStyles };
}

/** The colour a QuickStyleFillColor number names, in this theme and variant. */
function styleColor(theme: VisioTheme, value: number, variant: number): string | undefined {
  if (value >= 0 && value < 8) return theme.colors.get(["dk1", "lt1", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"][value]);
  if (value === 8) return theme.background;
  const at = value >= 200 ? value - 200 : value >= 100 ? value - 100 : -1;
  const colors = theme.variantColors.length ? theme.variantColors[variant % theme.variantColors.length] : undefined;
  return at >= 0 && at <= 6 ? colors?.[at] || undefined : undefined;
}

/**
 * The fill Visio paints a "Themed" shape with: its quick style's colour, painted with its fill style. Undefined when
 * the theme can't say (the caller then uses white), "none" when the style paints no fill.
 */
export function themeFill(
  theme: VisioTheme,
  quick: { color: number; matrix: number; variantColor: number; variantStyle: number },
): string | "none" | undefined {
  let colorValue = quick.color;
  let style: FillStyle | null | undefined;
  if (quick.matrix >= 1 && quick.matrix <= 6) style = theme.fillStyles[quick.matrix - 1];
  else if (quick.matrix >= 100 && quick.matrix <= 103) {
    const variant = theme.variantFills.length ? quick.variantStyle % theme.variantFills.length : -1;
    if (theme.monotone[variant]) colorValue = 100;
    const fillIndex = variant >= 0 ? theme.variantFills[variant][quick.matrix - 100] : 0;
    style = fillIndex ? theme.fillStyles[fillIndex - 1] : undefined;
  }
  const base = styleColor(theme, colorValue, quick.variantColor);
  if (style?.kind === "none") return "none";
  if (!style) return base;
  const { color } = style;
  const from = "hex" in color.base ? color.base.hex : "scheme" in color.base ? theme.colors.get(color.base.scheme) : base;
  return from ? applyChanges(from, color.changes) : undefined;
}

// Colour changes as DrawingML defines them, in percent: lumMod/lumOff work on HSL lightness, satMod on saturation,
// tint mixes towards white and shade towards black.
function applyChanges(hex: string, changes: [string, number][]): string {
  if (!changes.length) return hex;
  let [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  for (const [name, percent] of changes) {
    const amount = percent / 100;
    if (name === "tint") [r, g, b] = [r, g, b].map((channel) => channel * amount + (1 - amount));
    else if (name === "shade") [r, g, b] = [r, g, b].map((channel) => channel * amount);
    else if (name === "lumMod" || name === "lumOff" || name === "satMod") {
      const hsl = toHsl(r, g, b);
      const h = hsl[0];
      let [, s, l] = hsl;
      if (name === "lumMod") l *= amount;
      else if (name === "lumOff") l += amount;
      else s *= amount;
      [r, g, b] = fromHsl(h, Math.min(1, Math.max(0, s)), Math.min(1, Math.max(0, l)));
    }
  }
  return `#${[r, g, b].map((channel) => Math.round(Math.min(1, Math.max(0, channel)) * 255).toString(16).padStart(2, "0")).join("")}`;
}

function toHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    const at = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (at < 1 / 6) return p + (q - p) * 6 * at;
    if (at < 1 / 2) return q;
    if (at < 2 / 3) return p + (q - p) * (2 / 3 - at) * 6;
    return p;
  };
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)];
}
