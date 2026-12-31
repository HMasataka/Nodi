import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { mapDocumentColors } from "../src/document/colorRef.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { ShapeSvg } from "../src/pages/editor/components/molecules/CanvasNode/ShapeSvg.tsx";
import { undo } from "../src/document/history.ts";
import { vectorShape } from "../src/document/shapePath.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document as documentOf, frame, nodeOf, path, rectangle, resolveHex, success } from "./support/factories.ts";
import type { LinearFill, Stroke } from "../src/document/types.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const gradient: LinearFill = { type: "linear", start: { x: 0, y: 0 }, end: { x: 1, y: 0.5 }, stops: [{ position: 0, color: "#ff0000" }, { position: 1, color: "#0000ff" }] };
const stroke: Stroke = { color: gradient, width: 4, dash: [6, 3], cap: "round", join: "round" };
const line = path({ id: "line", width: 100, height: 40, style: { fill: { ...gradient }, stroke } });

test("線のグラデーションは要素の枠に合わせ、破線・端・角と組み合わせる。塗りの定義とは分ける", async () => {
  const markup = renderToStaticMarkup(<ShapeSvg shape={vectorShape(line, resolveHex)} gradientId="g" width={100} height={40} />);
  assert.match(markup, /<linearGradient id="g-stroke" x1="0" y1="0" x2="100" y2="20"/);
  assert.match(markup, /fill="url\(#g\)".*stroke="url\(#g-stroke\)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"[^>]*stroke-dasharray="6 3"/);
  const drawn: unknown[] = [];
  const { environment } = fakeCanvas({
    createLinearGradient: (...values: number[]) => ({ values, addColorStop() {} }),
    stroke() { drawn.push(this.strokeStyle.values, this.lineCap); },
  });
  success(await renderSingleFramePng(frame({ width: 100, height: 40, style: { fill: null, stroke: null }, children: [line] }), environment));
  assert.deepEqual(drawn, [[0, 0, 100, 20], "round"]);
});

test("MCP・Undo・保存と再読込で保たれ、円錐と辺線のグラデーションは拒否する", () => {
  const editor = agentEditor(documentOf(rectangle({ id: "box" })));
  const request = (method: string, args: object) => dispatchAgentRequest(editor.api, method, { id: "box", ...args });
  const value = { color: gradient, width: 2 };
  assert.deepEqual((responseData(request("set_shape_style", { stroke: value })).style as { stroke: Stroke }).stroke, value);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  const mapped = nodeOf(mapDocumentColors(editor.document, () => "#000000").children[0], "rectangle").style.stroke!.color as LinearFill;
  assert.deepEqual(mapped.stops.map(({ color }) => color), ["#000000", "#000000"]);
  assert.deepEqual(undo(editor.history).present.children[0], rectangle({ id: "box" }));
  const conic = { type: "conic", center: { x: 0.5, y: 0.5 }, angle: 0, stops: gradient.stops };
  assert.equal(request("set_shape_style", { stroke: { color: conic, width: 2 } }).ok, false);
  assert.equal(request("set_border", { border: { top: value } }).ok, false);
});
