import type { CustomIcon } from "../types";
import { COMPONENT_ICONS, componentIcon } from "./componentIcons";

/**
 * Icons people add themselves (a cloud provider's service icons, a company's product marks), kept in the diagram's
 * own file like the export logo: nothing is stored in the browser or fetched from anywhere. Whatever is uploaded
 * (PNG, JPEG, WebP or SVG) is drawn onto a small canvas and kept as a PNG, so a file never carries SVG (which can
 * hold scripts) and stays small. A component points at one by its key, `custom-…`.
 */

export type CustomIconKey = `custom-${string}`;

/** Enough for a cloud provider's usual set in one diagram. */
export const MAX_CUSTOM_ICONS = 60;
/** Drawn at 2× the 16-24 px they're shown at, so they're sharp in 2× exports. */
export const CUSTOM_ICON_PX = 48;
/** A 48 px PNG is a few kB; anything far bigger wasn't made here. */
const MAX_ICON_CHARS = 60_000;
const ICON_URI = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
const KEY = /^custom-[A-Za-z0-9_-]{1,40}$/;

export function isCustomIconKey(value: unknown): value is CustomIconKey {
  return typeof value === "string" && KEY.test(value);
}

function isIconImage(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_ICON_CHARS && ICON_URI.test(value);
}

/** The icons in a file, keeping only valid ones (first of any repeated key). */
export function parseCustomIcons(raw: unknown): CustomIcon[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const icons: CustomIcon[] = [];
  for (const item of raw) {
    if (icons.length >= MAX_CUSTOM_ICONS || !item || typeof item !== "object") continue;
    const { key, label, image } = item as Record<string, unknown>;
    if (!isCustomIconKey(key) || seen.has(key) || !isIconImage(image)) continue;
    seen.add(key);
    const name = typeof label === "string" && label.trim() ? label.trim().slice(0, 80) : "Icon";
    icons.push({ key, label: name, image });
  }
  return icons;
}

/** What an icon key shows: a built-in icon's drawing, or one of the diagram's own pictures, with its name. */
export interface IconLook {
  label: string;
  path?: string;
  image?: string;
}

export function iconLook(key: string | undefined, custom: readonly CustomIcon[] | undefined): IconLook | undefined {
  if (!key) return undefined;
  if (isCustomIconKey(key)) {
    const icon = custom?.find((candidate) => candidate.key === key);
    return icon ? { label: icon.label, image: icon.image } : undefined;
  }
  const builtIn = componentIcon(key);
  return builtIn ? { label: builtIn.label, path: builtIn.path } : undefined;
}

/** The name an icon is listed by (search, compare, CSV), or "". */
export function iconLabel(key: string | undefined, custom: readonly CustomIcon[] | undefined): string {
  return iconLook(key, custom)?.label ?? "";
}

/** A file name as an icon's name: "aws-lambda_64.svg" → "aws lambda 64". */
export function iconNameFromFile(name: string): string {
  return name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 80) || "Icon";
}

/**
 * Reads a picture the person chose and draws it into a small square PNG, centred, keeping its shape. Throws Error with
 * a message for the user.
 */
export async function iconFromFile(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) throw new Error("Choose a PNG, JPEG, WebP or SVG picture.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error("That picture couldn't be read.");
    }
    // An SVG without a size has none here: it's drawn at the icon's size.
    const width = image.naturalWidth || CUSTOM_ICON_PX;
    const height = image.naturalHeight || CUSTOM_ICON_PX;
    const scale = Math.min(CUSTOM_ICON_PX / width, CUSTOM_ICON_PX / height);
    const canvas = document.createElement("canvas");
    canvas.width = CUSTOM_ICON_PX;
    canvas.height = CUSTOM_ICON_PX;
    const drawn = { width: width * scale, height: height * scale };
    canvas.getContext("2d")!.drawImage(image, (CUSTOM_ICON_PX - drawn.width) / 2, (CUSTOM_ICON_PX - drawn.height) / 2, drawn.width, drawn.height);
    let uri: string;
    try {
      uri = canvas.toDataURL("image/png");
    } catch {
      // A browser refuses to read back some SVGs (those embedding web pages).
      throw new Error("That SVG can't be used. Try saving it as a PNG first.");
    }
    if (!isIconImage(uri)) throw new Error("That picture is too detailed to use as an icon. Try a simpler one.");
    return uri;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Every icon a component can show here: the built-in set, then the diagram's own. */
export function allIconKeys(custom: readonly CustomIcon[] | undefined): string[] {
  return [...COMPONENT_ICONS.map((icon) => icon.key), ...(custom ?? []).map((icon) => icon.key)];
}
