import assert from "node:assert/strict";
import { combineShapes } from "../src/document/commands/index.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { noOperation } from "./support/handlers.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { renderToStaticMarkup } from "react-dom/server";
import { ShapeSvg } from "../src/pages/editor/components/molecules/CanvasNode/ShapeSvg.tsx";
import { StrokeEditor } from "../src/pages/editor/components/molecules/StrokeEditor/StrokeEditor.tsx";
import { test } from "vitest";
import { undo } from "../src/document/history.ts";

import { agentEditor, responseData } from "./support/agentEditor.ts";
import { boxShape, ellipseShape, pathToString, vectorShape } from "../src/document/shapePath.ts";
import { corners, document as documentOf, ellipse, frame, path, rectangle, resolveHex, success } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";
import type { PathNode, Stroke, StrokeAlign } from "../src/document/types.ts";

const stroke = (align?: StrokeAlign): Stroke => ({ color: "#000000", width: 4, ...(align ? { align } : {}) });
const triangle: PathNode["commands"] = [{ kind: "move", x: 0, y: 0 }, { kind: "line", x: 1, y: 0 }, { kind: "line", x: 0, y: 1 }, { kind: "close" }];
const closed = (align?: StrokeAlign, fillRule: PathNode["fillRule"] = "evenodd") => path({ width: 20, height: 10, commands: triangle, fillRule, style: { fill: null, stroke: stroke(align) } });

test("矩形は線の中心を枠からずらし、丸めた角だけ半径を変える", () => {
  const box = (align?: StrokeAlign) => pathToString(boxShape(40, 30, rectangle({ style: { stroke: stroke(align), cornerRadii: { topLeft: 8, topRight: 0, bottomRight: 0, bottomLeft: 0 } } }).style, resolveHex).stroke ?? []);
  assert.equal(box(), box("inside"));
  assert.match(box(), /^M 8 2 L 38 2 L 38 28 L 2 28 L 2 8 A 6 6 /);
  assert.match(box("center"), /^M 8 0 L 40 0 L 40 30 L 0 30 L 0 8 A 8 8 /);
  assert.match(box("outside"), /^M 8 -2 L 42 -2 L 42 32 L -2 32 L -2 8 A 10 10 /);
});

test("楕円は半径を変え、枠より太い線は内側に描くときだけ枠に収める", () => {
  const shape = (align: StrokeAlign, width = 4) => ellipseShape(40, 30, ellipse({ style: { stroke: { ...stroke(align), width } } }).style, resolveHex);
  assert.match(pathToString(shape("outside").stroke ?? []), /^M 42 15 A 22 17 /);
  assert.equal(shape("inside", 50).strokeWidth, 30);
  assert.equal(shape("outside", 50).strokeWidth, 50);
});

test("閉じたパスは2倍の太さの線から内側か外側を残し、開いたパスは中央に描く", async () => {
  assert.deepEqual([vectorShape(closed(), resolveHex).strokeWidth, vectorShape(closed("inside"), resolveHex).strokeWidth], [4, 8]);
  const open = { ...closed("outside"), commands: triangle.slice(0, 3) };
  assert.equal(vectorShape(open, resolveHex).strokeSide, undefined);
  const markup = (align: StrokeAlign) => renderToStaticMarkup(<ShapeSvg shape={vectorShape(closed(align), resolveHex)} gradientId="g" width={20} height={10} />);
  assert.match(markup("inside"), /<clipPath id="g-side"><path[^>]*clip-rule="evenodd".*clip-path="url\(#g-side\)"/);
  assert.match(markup("outside"), /<mask id="g-side" maskUnits="userSpaceOnUse" x="-16" y="-16" width="52" height="42">.*fill="black" fill-rule="evenodd".*mask="url\(#g-side\)"/);
  const draw = async (align: StrokeAlign) => {
    const steps: unknown[] = [];
    const { environment } = fakeCanvas({ clip(rule: unknown) { if (rule) steps.push(["clip", rule]); }, stroke() { steps.push(["stroke", this.lineWidth]); }, fill(rule: unknown) { steps.push([this.globalCompositeOperation, rule]); } });
    success(await renderSingleFramePng(frame({ style: { fill: null, stroke: null }, children: [closed(align)] }), environment));
    return steps;
  };
  assert.deepEqual(await draw("inside"), [["clip", "evenodd"], ["stroke", 8]]);
  assert.deepEqual(await draw("outside"), [["stroke", 8], ["destination-out", "evenodd"]]);
});

test("MCP・Undo・保存と再読込で保たれ、既定の位置は省く。開いたパスでは拒否する", () => {
  const start = documentOf(rectangle({ id: "box" }), { ...closed(), id: "shape" }, { ...closed(), id: "line", commands: triangle.slice(0, 3) });
  const editor = agentEditor(start);
  const request = (id: string, align: string) => dispatchAgentRequest(editor.api, "set_shape_style", { id, stroke: { ...stroke(), align } });
  const saved = (id: string, align: StrokeAlign) => (responseData(request(id, align)).style as { stroke: Stroke }).stroke;
  assert.deepEqual(saved("box", "outside"), stroke("outside"));
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.deepEqual(undo(editor.history).present, start);
  assert.deepEqual([saved("box", "inside"), saved("shape", "inside"), saved("shape", "center")], [stroke(), stroke("inside"), stroke()]);
  assert.equal(request("line", "outside").ok, false);
  assert.equal(request("box", "middle").ok, false);
});

test("図形をパスに合成しても、線の位置を引き継ぐ", () => {
  const combined = (align?: StrokeAlign) => success(combineShapes(documentOf(rectangle({ id: "a", style: { stroke: stroke(align), cornerRadii: corners(0) } }), rectangle({ id: "b" })), ["a", "b"], "union")).node.style.stroke;
  assert.deepEqual([combined(), combined("center"), combined("outside")], [stroke("inside"), stroke(), stroke("outside")]);
});

test("線の位置は、開いたパスと辺ごとの線では選ばせない", () => {
  const show = (shape: boolean, open: boolean) => renderToStaticMarkup(<StrokeEditor style={closed().style} shape={shape} open={open} onChange={noOperation} />);
  assert.match(show(true, false), /aria-label="線の位置".*aria-checked="true"[^>]*>中央</);
  assert.match(show(false, false), /aria-label="線の位置".*aria-checked="true"[^>]*>内側</);
  assert.doesNotMatch(show(true, true), /線の位置/);
});
