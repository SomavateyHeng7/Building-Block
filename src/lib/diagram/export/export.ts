import type { Rect } from "@xyflow/react";
import { iconLabel } from "../features/customIcons";
import type { ActiveView } from "../store";
import { hasBranding, LOGO_HEIGHT } from "./branding";
import type { Branding, Diagram, DiagramEdge, DiagramNode, DiagramSection, LegendEntry } from "../types";

const PADDING = 40;
const HEADER_HEIGHT = 52;
const LEGEND_ROW_HEIGHT = 22;
const SWATCH = 14;
/** Keeps very large diagrams under browser canvas size limits. */
const MAX_CANVAS_SIDE = 12000;
/** iOS and iPadOS Safari refuse canvases over about 16.7 million pixels (4096 × 4096) and export blank. */
const MAX_CANVAS_AREA = 16_777_216;

/** Sharp (2×) where it fits, scaled down for big diagrams so the canvas stays within every browser's limits. */
export function exportPixelRatio(width: number, height: number): number {
  return Math.min(2, MAX_CANVAS_SIDE / Math.max(width, height), Math.sqrt(MAX_CANVAS_AREA / (width * height)));
}
const FONT_FAMILY = "Arial, Helvetica, sans-serif";

/** Leaves editing handles (resize and connection dots) and comment badges out of the picture. */
function keepInPicture(node: HTMLElement): boolean {
  const classes = node.classList;
  return (
    !classes?.contains("react-flow__resize-control") && !classes?.contains("react-flow__handle") && !classes?.contains("bb-comment-marker") &&
    !classes?.contains("bb-linked-badge") && !classes?.contains("bb-quick-add") && !classes?.contains("bb-label-handle")
  );
}

/**
 * `bounds` grown round the names that lie outside their components (`BlockTextStyle.labelPlace`), which the nodes'
 * own sizes don't count, so a picture doesn't cut them off. Measured on the canvas, whatever its zoom.
 */
export function boundsWithLabels(bounds: Rect, viewport: HTMLElement): Rect {
  const origin = viewport.getBoundingClientRect();
  const zoom = origin.width / viewport.offsetWidth || 1;
  let { x: left, y: top } = bounds;
  let right = left + bounds.width;
  let bottom = top + bounds.height;
  for (const label of viewport.querySelectorAll(".bb-label")) {
    const rect = label.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    left = Math.min(left, (rect.left - origin.left) / zoom);
    top = Math.min(top, (rect.top - origin.top) / zoom);
    right = Math.max(right, (rect.right - origin.left) / zoom);
    bottom = Math.max(bottom, (rect.bottom - origin.top) / zoom);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export interface ImageExportOptions {
  /** React Flow's `.react-flow__viewport` element. */
  viewport: HTMLElement;
  /** Canvas-space bounds of every node in the section. */
  bounds: Rect;
  title: string;
  legend: LegendEntry[];
  dark: boolean;
  /** A logo and accent colour for the title bar. */
  branding?: Branding;
  /** The view's alt text (`DiagramSection.alt`), put in the SVG's description. */
  alt?: string;
}

/** The accent bar across the top of a branded picture. */
const ACCENT_HEIGHT = 6;
/** The logo's height in the title bar. */
const LOGO_DRAWN_HEIGHT = 32;

/** A branded picture's logo, loaded and sized for the title bar; null without one, or if it won't load. */
async function loadLogo(branding: Branding | undefined): Promise<{ image: HTMLImageElement; width: number; height: number } | null> {
  if (!branding?.logo) return null;
  const image = new Image();
  image.src = branding.logo;
  try {
    await image.decode();
  } catch {
    return null;
  }
  if (!image.naturalWidth || !image.naturalHeight) return null;
  const height = Math.min(LOGO_DRAWN_HEIGHT, LOGO_HEIGHT);
  return { image, height, width: Math.round((image.naturalWidth / image.naturalHeight) * height) };
}

/** Legend entries actually used in a section, in legend order. */
export function legendUsedIn(diagram: Diagram, section: Pick<DiagramSection, "nodes" | "sequence">): LegendEntry[] {
  const used = new Set(
    [...section.nodes.map((node) => node.data.colorKey), ...(section.sequence?.participants ?? []).map((participant) => participant.colorKey)].filter(Boolean),
  );
  return diagram.legend.filter((entry) => used.has(entry.key));
}

/** "Plan — Current", plus the component for an internal design: "Plan — Current — Orders (internal design)". */
export function exportTitle(diagram: Diagram, view: ActiveView): string {
  if (view.parent) return `${diagram.name} — ${view.parent.section.name} — ${view.name} (internal design)`;
  return diagram.sections.length > 1 ? `${diagram.name} — ${view.name}` : diagram.name;
}

/** Each canvas in a section: the tab itself, then each component's internal design that has something in it. */
function viewsOf(section: DiagramSection): { partOf: string; nodes: DiagramNode[]; edges: DiagramEdge[] }[] {
  return [
    { partOf: "", nodes: section.nodes, edges: section.edges ?? [] },
    ...section.nodes.flatMap((node) =>
      node.data.kind === "block" && node.data.detail?.nodes.length
        ? [{ partOf: node.data.label, nodes: node.data.detail.nodes, edges: node.data.detail.edges ?? [] }]
        : [],
    ),
  ];
}

interface LegendLayout {
  items: { entry: LegendEntry; x: number; row: number }[];
  legendHeight: number;
  totalWidth: number;
  totalHeight: number;
}

/** Legend items flow left to right and wrap at the image width; also gives the final image size. */
function layoutLegend(legend: LegendEntry[], width: number, height: number): LegendLayout {
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = `12px ${FONT_FAMILY}`;
  const items: LegendLayout["items"] = [];
  let x = PADDING;
  let row = 0;
  for (const entry of legend) {
    const itemWidth = SWATCH + 6 + measure.measureText(entry.label).width + 20;
    if (x + itemWidth > Math.max(width, 480) - PADDING && x > PADDING) {
      row += 1;
      x = PADDING;
    }
    items.push({ entry, x, row });
    x += itemWidth;
  }
  const legendHeight = legend.length ? 28 + (row + 1) * LEGEND_ROW_HEIGHT + PADDING / 2 : 0;
  const totalWidth = Math.max(width, legend.length ? 480 : 0);
  return { items, legendHeight, totalWidth, totalHeight: HEADER_HEIGHT + height + legendHeight };
}

export type RenderedComposite = { canvas: HTMLCanvasElement; width: number; height: number };

/** Renders the diagram at 1:1 zoom with a title above and the legend below. */
export async function renderComposite(
  options: ImageExportOptions,
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const { toCanvas } = await import("html-to-image");
  const { viewport, bounds, title, legend, dark, branding } = options;
  const logo = await loadLogo(branding);

  const width = Math.ceil(bounds.width + PADDING * 2);
  const height = Math.ceil(bounds.height + PADDING * 2);
  const colors = dark
    ? { background: "#0a0a0a", text: "#ededed", muted: "#a1a1aa", swatchBorder: "rgba(255,255,255,0.3)" }
    : { background: "#ffffff", text: "#171717", muted: "#52525b", swatchBorder: "rgba(0,0,0,0.25)" };

  const { items, totalWidth, totalHeight } = layoutLegend(legend, width, height);

  const pixelRatio = exportPixelRatio(totalWidth, totalHeight);
  const diagramCanvas = await toCanvas(viewport, {
    backgroundColor: colors.background,
    width,
    height,
    pixelRatio,
    style: {
      width: `${width}px`,
      height: `${height}px`,
      transform: `translate(${PADDING - bounds.x}px, ${PADDING - bounds.y}px) scale(1)`,
    },
    // Leave resize handles out of the picture.
    filter: keepInPicture,
  });

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(totalWidth * pixelRatio);
  canvas.height = Math.round(totalHeight * pixelRatio);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(pixelRatio, pixelRatio);
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, totalWidth, totalHeight);

  if (hasBranding(branding) && branding.color) {
    ctx.fillStyle = branding.color;
    ctx.fillRect(0, 0, totalWidth, ACCENT_HEIGHT);
  }
  ctx.fillStyle = colors.text;
  ctx.font = `bold 18px ${FONT_FAMILY}`;
  ctx.textBaseline = "middle";
  ctx.fillText(title, PADDING, HEADER_HEIGHT / 2 + 8);
  if (logo) ctx.drawImage(logo.image, totalWidth - PADDING - logo.width, (HEADER_HEIGHT + ACCENT_HEIGHT - logo.height) / 2, logo.width, logo.height);

  ctx.drawImage(diagramCanvas, 0, HEADER_HEIGHT, width, height);

  if (legend.length) {
    const legendTop = HEADER_HEIGHT + height;
    ctx.fillStyle = colors.muted;
    ctx.font = `bold 11px ${FONT_FAMILY}`;
    ctx.fillText("LEGEND", PADDING, legendTop + 12);
    ctx.font = `12px ${FONT_FAMILY}`;
    for (const item of items) {
      const y = legendTop + 28 + item.row * LEGEND_ROW_HEIGHT;
      ctx.fillStyle = item.entry.color;
      ctx.fillRect(item.x, y, SWATCH, SWATCH);
      ctx.strokeStyle = colors.swatchBorder;
      ctx.strokeRect(item.x + 0.5, y + 0.5, SWATCH - 1, SWATCH - 1);
      ctx.fillStyle = colors.text;
      ctx.fillText(item.entry.label, item.x + SWATCH + 6, y + SWATCH / 2);
    }
  }

  return { canvas, width: totalWidth, height: totalHeight };
}

export async function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not render PNG");
  return blob;
}

/** The paper a PDF is printed on: "fit" sizes each page to its picture (nothing is scaled or cropped). */
export type PaperSize = "fit" | "a4" | "a3" | "letter" | "legal";
export type PaperOrientation = "auto" | "landscape" | "portrait";
export interface PdfPageSetup {
  paper: PaperSize;
  /** "auto" turns the page the way the picture is wider. */
  orientation: PaperOrientation;
}
export const DEFAULT_PDF_PAGE: PdfPageSetup = { paper: "fit", orientation: "auto" };

/** Portrait width × height in PDF points (1/72 inch). */
export const PAPER_SIZES: Record<Exclude<PaperSize, "fit">, { label: string; width: number; height: number }> = {
  a4: { label: "A4", width: 595.28, height: 841.89 },
  a3: { label: "A3", width: 841.89, height: 1190.55 },
  letter: { label: "Letter", width: 612, height: 792 },
  legal: { label: "Legal", width: 612, height: 1008 },
};
/** Half an inch round the picture on paper, as printers need. */
const PAPER_MARGIN = 36;
/** Pictures are rendered at 2×, so they can grow that much on paper before they blur. */
const MAX_PAPER_SCALE = 2;

/**
 * Where a picture goes on a PDF page: on "fit" paper the page is the picture; on a paper size the page is turned as
 * asked (or as the picture is wider) and the picture is scaled to fit inside the margins, centred, never cropped.
 */
export function pdfPageLayout(picture: { width: number; height: number }, setup: PdfPageSetup = DEFAULT_PDF_PAGE) {
  if (setup.paper === "fit") {
    return { pageWidth: picture.width, pageHeight: picture.height, x: 0, y: 0, width: picture.width, height: picture.height };
  }
  const paper = PAPER_SIZES[setup.paper];
  const landscape = setup.orientation === "auto" ? picture.width > picture.height : setup.orientation === "landscape";
  const pageWidth = landscape ? paper.height : paper.width;
  const pageHeight = landscape ? paper.width : paper.height;
  const scale = Math.min((pageWidth - 2 * PAPER_MARGIN) / picture.width, (pageHeight - 2 * PAPER_MARGIN) / picture.height, MAX_PAPER_SCALE);
  const width = picture.width * scale;
  const height = picture.height * scale;
  return { pageWidth, pageHeight, x: (pageWidth - width) / 2, y: (pageHeight - height) / 2, width, height };
}

/** A PDF with one page per picture: each page sized to its picture, or on the paper chosen (`pdfPageLayout`). */
export async function pdfFromPages(
  pages: RenderedComposite[],
  setup: PdfPageSetup = DEFAULT_PDF_PAGE,
  /** The document's title and subject (the tabs' alt text), which PDF readers show and read out. */
  about?: { title?: string; subject?: string },
): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  let pdf: InstanceType<typeof jsPDF> | null = null;
  for (const page of pages) {
    const layout = pdfPageLayout(page, setup);
    const format: [number, number] = [layout.pageWidth, layout.pageHeight];
    const orientation = layout.pageWidth >= layout.pageHeight ? "landscape" : "portrait";
    if (!pdf) pdf = new jsPDF({ orientation, unit: "pt", format });
    else pdf.addPage(format, orientation);
    pdf.addImage(page.canvas.toDataURL("image/png"), "PNG", layout.x, layout.y, layout.width, layout.height);
  }
  if (!pdf) throw new Error("Nothing to put in the PDF");
  if (about?.title || about?.subject) {
    pdf.setProperties({ ...(about.title ? { title: about.title } : {}), ...(about.subject ? { subject: about.subject.slice(0, 2000) } : {}) });
  }
  return pdf.output("blob");
}

/**
 * One quoted CSV cell. Text starting with = + - @ (or a tab or carriage return) would run as a formula in
 * Excel or Sheets, and diagram files are shared, so such cells get a leading apostrophe to stay text.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Rows joined as CSV, with a byte-order mark so Excel reads the file as UTF-8. */
export function toCsv(rows: string[][]): string {
  return "\ufeff" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

/** Every connection on every canvas: who talks to whom, how, and what flows. */
export function connectionsCsv(diagram: Diagram): Blob {
  return new Blob([toCsv(connectionRows(diagram))], { type: "text/csv;charset=utf-8" });
}

/** The connection list's rows. "Part of" names the component whose internal design (L2) a row is in. */
export function connectionRows(diagram: Diagram): string[][] {
  const rows: string[][] = [
    ["Section", "Part of", "From", "To", "Direction", "Line", "What flows", "Protocol or technology", "Description"],
  ];
  const directions = { forward: "One way", both: "Both ways", none: "No arrow" };
  for (const section of diagram.sections) {
    for (const view of viewsOf(section)) {
      const nameOf = (id: string) => view.nodes.find((node) => node.id === id)?.data.label ?? "";
      for (const edge of view.edges) {
        rows.push([
          section.name,
          view.partOf,
          nameOf(edge.source),
          nameOf(edge.target),
          directions[edge.direction ?? "forward"],
          edge.style === "dashed" ? "Dashed" : "Solid",
          edge.label ?? "",
          edge.protocol ?? "",
          edge.description ?? "",
        ]);
      }
    }
  }
  return rows;
}

/** Every container and component on every canvas, for the solution document's component catalogue. */
export function componentsCsv(diagram: Diagram): Blob {
  return new Blob([toCsv(componentRows(diagram))], { type: "text/csv;charset=utf-8" });
}

/**
 * The component list's rows: each tab's containers and components, then what each component is made of.
 * "Part of" names the component whose internal design (L2) a row is in.
 */
export function componentRows(diagram: Diagram): string[][] {
  const categories = new Map(diagram.legend.map((entry) => [entry.key, entry.label]));
  const rows: string[][] = [
    ["Section", "Part of", "Type", "Name", "Container", "Category", "Icon", "Technology", "Owner", "Description", "Notes", "Link", "Alt text", ...(diagram.fields ?? [])],
  ];
  for (const section of diagram.sections) {
    for (const view of viewsOf(section)) {
      for (const node of view.nodes) {
        if (node.type === "text") continue;
        const parent = view.nodes.find((candidate) => candidate.id === node.parentId);
        rows.push([
          section.name,
          view.partOf,
          node.type === "container" ? "Container" : "Component",
          node.data.label,
          parent?.data.label ?? "",
          node.data.colorKey ? (categories.get(node.data.colorKey) ?? "") : "",
          node.data.kind === "block" ? iconLabel(node.data.icon, diagram.icons) : "",
          node.data.technology ?? "",
          node.data.owner ?? "",
          node.data.description ?? "",
          node.data.notes ?? "",
          node.data.link ?? "",
          node.data.alt ?? "",
          ...(diagram.fields ?? []).map((field) => node.data.fields?.[field] ?? ""),
        ]);
      }
    }
  }
  return rows;
}

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * SVG with the title and legend as real, editable text and shapes. The diagram itself is embedded
 * as a nested SVG picture, so individual boxes aren't separate shapes in a vector editor.
 */
export async function renderSvg(options: ImageExportOptions): Promise<Blob> {
  const { toSvg } = await import("html-to-image");
  const { viewport, bounds, title, legend, dark, branding, alt } = options;
  const logo = await loadLogo(branding);
  const width = Math.ceil(bounds.width + PADDING * 2);
  const height = Math.ceil(bounds.height + PADDING * 2);
  const colors = dark
    ? { background: "#0a0a0a", text: "#ededed", muted: "#a1a1aa", swatchBorder: "rgba(255,255,255,0.3)" }
    : { background: "#ffffff", text: "#171717", muted: "#52525b", swatchBorder: "rgba(0,0,0,0.25)" };
  const { items, totalWidth, totalHeight } = layoutLegend(legend, width, height);

  const diagramUri = await toSvg(viewport, {
    backgroundColor: colors.background,
    width,
    height,
    style: {
      width: `${width}px`,
      height: `${height}px`,
      transform: `translate(${PADDING - bounds.x}px, ${PADDING - bounds.y}px) scale(1)`,
    },
    filter: keepInPicture,
  });

  const legendTop = HEADER_HEIGHT + height;
  const legendSvg = legend.length
    ? `<text x="${PADDING}" y="${legendTop + 12}" fill="${colors.muted}" font-size="11" font-weight="bold" dominant-baseline="middle">LEGEND</text>` +
      items
        .map((item) => {
          const y = legendTop + 28 + item.row * LEGEND_ROW_HEIGHT;
          return (
            `<rect x="${item.x + 0.5}" y="${y + 0.5}" width="${SWATCH - 1}" height="${SWATCH - 1}" fill="${item.entry.color}" stroke="${colors.swatchBorder}"/>` +
            `<text x="${item.x + SWATCH + 6}" y="${y + SWATCH / 2}" fill="${colors.text}" font-size="12" dominant-baseline="middle">${escapeXml(item.entry.label)}</text>`
          );
        })
        .join("")
    : "";

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${totalHeight}" viewBox="0 0 ${totalWidth} ${totalHeight}" font-family="${FONT_FAMILY}" role="img" aria-labelledby="bb-title${alt ? " bb-desc" : ""}">` +
    // Screen readers and search read these: the title, and the alt text written for the tab.
    `<title id="bb-title">${escapeXml(title)}</title>` +
    (alt ? `<desc id="bb-desc">${escapeXml(alt)}</desc>` : "") +
    `<rect width="100%" height="100%" fill="${colors.background}"/>` +
    (hasBranding(branding) && branding.color ? `<rect width="${totalWidth}" height="${ACCENT_HEIGHT}" fill="${branding.color}"/>` : "") +
    (logo && branding?.logo
      ? `<image x="${totalWidth - PADDING - logo.width}" y="${(HEADER_HEIGHT + ACCENT_HEIGHT - logo.height) / 2}" width="${logo.width}" height="${logo.height}" href="${branding.logo}"/>`
      : "") +
    `<text x="${PADDING}" y="${HEADER_HEIGHT / 2 + 8}" fill="${colors.text}" font-size="18" font-weight="bold" dominant-baseline="middle">${escapeXml(title)}</text>` +
    `<image x="0" y="${HEADER_HEIGHT}" width="${width}" height="${height}" href="${diagramUri}"/>` +
    legendSvg +
    `</svg>`;
  return new Blob([svg], { type: "image/svg+xml" });
}
