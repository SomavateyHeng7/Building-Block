import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { getActiveSection, useDiagramStore } from "@/lib/diagram/store";
import { parseDiagram } from "@/lib/diagram/validate";
import { isBuiltInMark, lineEnds, markShapes, withLineEnd, LINE_ENDS } from "@/lib/diagram/lineEnds";
import { freeLineBox, freeLineEnds, straightened, LINE_PAD } from "@/lib/diagram/freeLine";
import { BASIC_SHAPES, isFlowchart } from "@/lib/diagram/shapes";
import { toFlowEdges } from "@/lib/diagram/layout/flowAdapter";
import { parseDrawio } from "@/lib/diagram/import/importDrawio";
import { styleOfNode, paintNode } from "@/lib/diagram/features/formatPainter";
import type { DiagramEdge, DiagramNode } from "@/lib/diagram/types";

const store = () => useDiagramStore.getState();
const view = () => getActiveSection(store().diagram);
const nodeOf = (id: string) => view().nodes.find((node) => node.id === id)!;
const edgeOf = (id: string) => (view().edges ?? []).find((edge) => edge.id === id)!;

beforeEach(() => {
  vi.stubGlobal("window", {});
  store().loadDiagram(createBlankDiagram());
});

function twoJoined() {
  store().addBlock({ x: 0, y: 0 });
  const a = store().selectedNodeIds[0];
  store().addBlock({ x: 400, y: 0 });
  const b = store().selectedNodeIds[0];
  const id = store().addConnection({ source: a, target: b })!;
  return { a, b, id };
}

describe("line ends (Visio's arrows, UML and crow's foot)", () => {
  it("reads the ends from the arrows setting until one is chosen, and folds plain arrows back into it", () => {
    expect(lineEnds({})).toEqual({ start: "none", end: "arrow" });
    expect(lineEnds({ direction: "both", arrowhead: "open" })).toEqual({ start: "open", end: "open" });
    expect(lineEnds({ direction: "none", endMark: "many" })).toEqual({ start: "none", end: "many" });
    // Arrows at both ends are the "both" setting, not two marks.
    expect(withLineEnd({}, "start", "arrow")).toEqual({ startMark: undefined, endMark: undefined, direction: "both", arrowhead: undefined });
    expect(withLineEnd({}, "end", "none")).toMatchObject({ direction: "none" });
    // An arrow only at the start, a diamond, a crow's foot: kept as marks.
    expect(withLineEnd({}, "end", "none").startMark).toBeUndefined();
    expect(withLineEnd({ direction: "none" }, "start", "arrow")).toEqual({ startMark: "arrow", endMark: "none" });
    expect(withLineEnd({}, "start", "only-one")).toEqual({ startMark: "only-one", endMark: "arrow" });
  });

  it("draws every mark, and leaves filled and open arrows to React Flow so old lines look as they did", () => {
    for (const { mark } of LINE_ENDS) {
      if (mark === "none") expect(markShapes(mark)).toEqual([]);
      else expect(markShapes(mark).length).toBeGreaterThan(0);
    }
    expect(LINE_ENDS.filter((info) => !isBuiltInMark(info.mark)).map((info) => info.mark)).toEqual([
      "circle",
      "hollow",
      "diamond-open",
      "diamond",
      "one",
      "only-one",
      "zero-one",
      "many",
      "one-many",
      "zero-many",
    ]);
    const edges: DiagramEdge[] = [
      { id: "plain", source: "a", target: "b" },
      { id: "er", source: "a", target: "b", startMark: "only-one", endMark: "zero-many" },
      { id: "mixed", source: "a", target: "b", startMark: "diamond", endMark: "arrow" },
    ];
    const [plain, er, mixed] = toFlowEdges(edges, null, false);
    expect(plain.markerEnd).toMatchObject({ type: "arrowclosed" });
    expect(plain.data?.marks).toBeUndefined();
    expect(er.markerStart).toBeUndefined();
    expect(er.markerEnd).toBeUndefined();
    expect(er.data?.marks).toMatchObject({ start: "only-one", end: "zero-many", paper: "#ffffff" });
    expect(mixed.data?.marks).toMatchObject({ start: "diamond" });
    expect(mixed.data?.marks?.end).toBeUndefined();
    expect(mixed.markerEnd).toMatchObject({ type: "arrowclosed" });
  });

  it("keeps marks and glue points in files, drops nonsense, and reverses a line in place", () => {
    const { id } = twoJoined();
    store().updateConnection(id, { startMark: "only-one", endMark: "zero-many", sourceAt: 0.25 });
    const saved = JSON.parse(JSON.stringify(store().diagram));
    const { diagram } = parseDiagram(saved);
    const edge = diagram.sections[0].edges![0];
    expect(edge).toMatchObject({ startMark: "only-one", endMark: "zero-many", sourceAt: 0.25 });
    saved.sections[0].edges[0] = { ...saved.sections[0].edges[0], startMark: "spiral", sourceAt: 7, targetAt: 0.5 };
    const bad = parseDiagram(saved).diagram.sections[0].edges![0];
    expect(bad.startMark).toBeUndefined();
    expect(bad.sourceAt).toBeUndefined();
    expect(bad.targetAt).toBeUndefined();

    store().reverseConnection(id);
    const reversed = edgeOf(id);
    // The marks stay start and end (so they swap round, as an arrow does); the glued end stays where it joins.
    expect(reversed).toMatchObject({ startMark: "only-one", endMark: "zero-many", targetAt: 0.25 });
    expect(reversed.sourceAt).toBeUndefined();
  });
});

describe("glue to a point along a side", () => {
  it("joins an end where it was dropped, which stops it following the boxes round, and halfway is the middle", () => {
    const { a, b, id } = twoJoined();
    expect(store().reconnectConnection(id, { source: a, target: b, sourceSide: "right", targetSide: "left", sourceAt: 0.25 })).toBe(true);
    expect(edgeOf(id)).toMatchObject({ sourceAt: 0.25 });
    expect(edgeOf(id).autoSides).toBeUndefined();
    store().reconnectConnection(id, { source: a, target: b, sourceSide: "right", targetSide: "left", sourceAt: 0.5 });
    expect(edgeOf(id).sourceAt).toBeUndefined();
    expect(edgeOf(id).autoSides).toBe(true);
  });
});

describe("basic shapes, rotation, text and outline", () => {
  it("adds basic shapes that don't make a tab a flowchart", () => {
    for (const info of BASIC_SHAPES) store().addBlock({ x: 0, y: 0 }, null, undefined, info.shape);
    expect(view().nodes.map((node) => (node.data.kind === "block" ? node.data.shape : undefined))).toEqual(BASIC_SHAPES.map((info) => info.shape));
    expect(view().nodes.every((node) => node.data.label !== "")).toBe(true);
    expect(isFlowchart(view().nodes)).toBe(false);
    store().addBlock({ x: 0, y: 0 }, null, undefined, "decision");
    expect(isFlowchart(view().nodes)).toBe(true);
  });

  it("turns a quarter about the middle, swapping width and height; four turns are where it started", () => {
    store().addBlock({ x: 100, y: 100 }, null, undefined, "arrow");
    const id = store().selectedNodeIds[0];
    const { position, size } = nodeOf(id);
    store().rotateNodes([id], 90);
    expect(nodeOf(id).size).toEqual({ width: size.height, height: size.width });
    expect(nodeOf(id).data).toMatchObject({ rotation: 90 });
    const middle = (node: DiagramNode) => ({ x: node.position.x + node.size.width / 2, y: node.position.y + node.size.height / 2 });
    expect(middle(nodeOf(id))).toEqual({ x: position.x + size.width / 2, y: position.y + size.height / 2 });
    store().rotateNodes([id], -90);
    expect(nodeOf(id).data).not.toHaveProperty("rotation");
    store().rotateNodes([id], 90);
    store().rotateNodes([id], 90);
    expect(nodeOf(id).data).toMatchObject({ rotation: 180 });
    store().rotateNodes([id], 90);
    store().rotateNodes([id], 90);
    expect(nodeOf(id).data.kind === "block" && nodeOf(id).data.rotation).toBeFalsy();
    expect(nodeOf(id).position).toEqual(position);
    // A plain box keeps no rotation: it looks the same turned, so only its sides swap.
    store().addBlock({ x: 0, y: 0 });
    const box = store().selectedNodeIds[0];
    store().rotateNodes([box], 90);
    expect(nodeOf(box).data).not.toHaveProperty("rotation");
  });

  it("sets text and outline on many components in one step, keeps them in files, and paints them", () => {
    store().addBlock({ x: 0, y: 0 });
    const a = store().selectedNodeIds[0];
    store().addBlock({ x: 300, y: 0 });
    const b = store().selectedNodeIds[0];
    const steps = store().past.length;
    store().updateBlockStyle([a, b], { textColor: "#ff0000", fontSize: 18, bold: true, outlineColor: "#00ff00", outlineStyle: "dashed" });
    expect(store().past.length).toBe(steps + 1);
    expect(nodeOf(b).data).toMatchObject({ textColor: "#ff0000", fontSize: 18, bold: true, outlineColor: "#00ff00", outlineStyle: "dashed" });
    store().updateBlockStyle([a], { bold: false, textColor: undefined });
    expect(nodeOf(a).data).not.toHaveProperty("bold");
    expect(nodeOf(a).data).not.toHaveProperty("textColor");

    const saved = JSON.parse(JSON.stringify(store().diagram));
    saved.sections[0].nodes[1].data = { ...saved.sections[0].nodes[1].data, fontSize: 500, textColor: "red", rotation: 45 };
    const parsed = parseDiagram(saved).diagram.sections[0].nodes[1].data;
    expect(parsed).toMatchObject({ fontSize: 96, bold: true, outlineColor: "#00ff00" });
    expect(parsed).not.toHaveProperty("textColor");
    expect(parsed).not.toHaveProperty("rotation");

    store().addBlock({ x: 600, y: 0 });
    const c = store().selectedNodeIds[0];
    const painted = paintNode(nodeOf(c), styleOfNode(nodeOf(b)));
    expect(painted.data).toMatchObject({ fontSize: 18, outlineColor: "#00ff00", outlineStyle: "dashed" });
  });
});

describe("where a component's name goes (Visio's text block)", () => {
  it("is set in one step, undone, kept in files and painted onto others", () => {
    store().addBlock({ x: 0, y: 0 });
    const a = store().selectedNodeIds[0];
    store().updateBlockStyle([a], { labelPlace: "outside-bottom", labelOffset: { x: 4, y: 10 } });
    expect(nodeOf(a).data).toMatchObject({ labelPlace: "outside-bottom", labelOffset: { x: 4, y: 10 } });

    const reread = (look: object) => {
      const saved = JSON.parse(JSON.stringify(store().diagram));
      Object.assign(saved.sections[0].nodes[0].data, look);
      return parseDiagram(saved).diagram.sections[0].nodes[0].data;
    };
    expect(reread({})).toMatchObject({ labelPlace: "outside-bottom", labelOffset: { x: 4, y: 10 } });
    const odd = reread({ labelPlace: "sideways", labelOffset: { x: "far" } });
    expect(odd).not.toHaveProperty("labelPlace");
    expect(odd).not.toHaveProperty("labelOffset");
    expect(reread({ labelPlace: "center" })).not.toHaveProperty("labelPlace");

    store().addBlock({ x: 300, y: 0 });
    const b = store().selectedNodeIds[0];
    expect(paintNode(nodeOf(b), styleOfNode(nodeOf(a))).data).toMatchObject({ labelPlace: "outside-bottom" });
    store().updateBlockStyle([a], { labelPlace: undefined, labelOffset: undefined });
    expect(nodeOf(a).data).not.toHaveProperty("labelPlace");
    store().undo();
    expect(nodeOf(a).data).toMatchObject({ labelPlace: "outside-bottom" });
  });
});

describe("free lines (Visio's Line tool)", () => {
  it("is a box drawn corner to corner, made from its two ends whichever way it's pulled", () => {
    expect(freeLineBox({ x: 100, y: 100 }, { x: 300, y: 200 })).toEqual({
      position: { x: 100 - LINE_PAD, y: 100 - LINE_PAD },
      size: { width: 200 + 2 * LINE_PAD, height: 100 + 2 * LINE_PAD },
      start: "top-left",
    });
    const up = freeLineBox({ x: 300, y: 200 }, { x: 100, y: 100 });
    expect(up.start).toBe("bottom-right");
    const ends = freeLineEnds(up.start, up.size);
    expect({ x: up.position.x + ends.start.x, y: up.position.y + ends.start.y }).toEqual({ x: 300, y: 200 });
    expect({ x: up.position.x + ends.end.x, y: up.position.y + ends.end.y }).toEqual({ x: 100, y: 100 });
    // A level line pulled to the left keeps pointing left.
    expect(freeLineBox({ x: 300, y: 50 }, { x: 100, y: 50 }).start).toBe("top-right");
    // Shift: level, upright or 45°.
    expect(straightened({ x: 0, y: 0 }, { x: 100, y: 8 })).toEqual({ x: 100, y: 0 });
    expect(straightened({ x: 0, y: 0 }, { x: 100, y: 90 })).toMatchObject({ x: 95, y: 95 });
  });

  it("adds, moves its ends in one undo step per drag, styles, saves and reads back; nothing joins to it", () => {
    store().addFreeLine({ x: 50, y: 50 });
    const id = store().selectedNodeIds[0];
    expect(nodeOf(id).data).toMatchObject({ kind: "text", label: "", line: { start: "top-left", endMark: "arrow" } });
    const steps = store().past.length;
    store().placeFreeLine(id, { x: 58, y: 58 }, { x: 200, y: 120 }, { coalesceKey: "drag-1" });
    store().placeFreeLine(id, { x: 58, y: 58 }, { x: 260, y: 160 }, { coalesceKey: "drag-1" });
    expect(store().past.length).toBe(steps + 1);
    expect(nodeOf(id).size).toEqual({ width: 202 + 2 * LINE_PAD, height: 102 + 2 * LINE_PAD });
    store().updateFreeLine(id, { startMark: "diamond", color: "#123456", style: "dashed", endMark: "none" });
    expect((nodeOf(id).data as { line: object }).line).toEqual({ start: "top-left", startMark: "diamond", color: "#123456", style: "dashed" });
    const saved = JSON.parse(JSON.stringify(store().diagram));
    expect(parseDiagram(saved).diagram.sections[0].nodes[0].data).toMatchObject({ line: { startMark: "diamond", style: "dashed" } });
    store().addBlock({ x: 400, y: 400 });
    expect(store().addConnection({ source: id, target: store().selectedNodeIds[0] })).toBeNull();
  });
});

describe("draw.io's line ends and basic shapes come in", () => {
  it("keeps ER ends and diamonds, and reads circles, clouds and turned arrows", async () => {
    const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
      <mxCell id="a" value="Customer" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="120" height="60" as="geometry"/></mxCell>
      <mxCell id="b" value="Order" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="300" y="0" width="120" height="60" as="geometry"/></mxCell>
      <mxCell id="c" value="Internet" style="ellipse;shape=cloud;" vertex="1" parent="1"><mxGeometry x="0" y="200" width="160" height="90" as="geometry"/></mxCell>
      <mxCell id="d" value="Go" style="shape=singleArrow;rotation=90;" vertex="1" parent="1"><mxGeometry x="300" y="200" width="100" height="40" as="geometry"/></mxCell>
      <mxCell id="f" value="Dot" style="ellipse;aspect=fixed;" vertex="1" parent="1"><mxGeometry x="500" y="200" width="60" height="60" as="geometry"/></mxCell>
      <mxCell id="e1" style="edgeStyle=entityRelationEdgeStyle;startArrow=ERmandOne;endArrow=ERzeroToMany;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
      <mxCell id="e2" style="endArrow=diamondThin;endFill=0;" edge="1" parent="1" source="b" target="c"><mxGeometry relative="1" as="geometry"/></mxCell>
      <mxCell id="e3" style="endArrow=block;endFill=0;" edge="1" parent="1" source="c" target="d"><mxGeometry relative="1" as="geometry"/></mxCell>
      <mxCell id="e4" style="" edge="1" parent="1" source="d" target="f"><mxGeometry relative="1" as="geometry"/></mxCell>
    </root></mxGraphModel>`;
    const { sections } = await parseDrawio(xml);
    const [section] = sections;
    const byName = (name: string) => section.nodes.find((node) => node.data.label === name)!;
    expect(byName("Internet").data).toMatchObject({ shape: "cloud" });
    expect(byName("Dot").data).toMatchObject({ shape: "ellipse" });
    expect(byName("Go").data).toMatchObject({ shape: "arrow", rotation: 90 });
    expect(byName("Go").size).toEqual({ width: 40, height: 100 });
    const [er, aggregation, inherits, plain] = section.edges!;
    expect(er).toMatchObject({ startMark: "only-one", endMark: "zero-many" });
    expect(aggregation).toMatchObject({ startMark: "none", endMark: "diamond-open" });
    expect(inherits).toMatchObject({ endMark: "hollow" });
    expect(plain.startMark).toBeUndefined();
    expect(plain.endMark).toBeUndefined();
  });
});
