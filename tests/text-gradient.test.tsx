import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test, vi } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { mapDocumentColors } from "../src/document/colorRef.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { solidTextColor } from "../src/document/fill.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document as documentOf, frame, nodeOf, success, text } from "./support/factories.ts";
import type { LinearFill, TextNode } from "../src/document/types.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const gradient: LinearFill = { type: "linear", start: { x: 0, y: 0 }, end: { x: 1, y: 0.5 }, stops: [{ position: 0, color: "#ff0000" }, { position: 1, color: "#0000ff" }] };
const label = (values: Partial<TextNode> = {}, style: Partial<TextNode["style"]> = {}) =>
  nodeOf(text({ id: "label", width: 100, height: 60, content: "色A", ...values, style: { color: gradient, ...style } }), "text");

/** 描いた文字と、その色。グラデーションは始点と終点で表す。 */
async function drawnTexts(node: TextNode): Promise<unknown[][]> {
  const drawn: unknown[][] = [];
  const { environment } = fakeCanvas({
    createLinearGradient: (...line: number[]) => ({ line, addColorStop() {} }),
    fillText(value: string) { drawn.push([value, this.fillStyle.line ?? this.fillStyle]); },
  });
  success(await renderSingleFramePng(frame({ width: 200, height: 100, style: { fill: null, stroke: null }, children: [node] }), environment));
  return drawn;
}

test("PNG では、テキストの枠を範囲にして塗り、部分装飾の色を優先する", async () => {
  assert.deepEqual(await drawnTexts(label()), [["色A", [0, 0, 100, 30]]]);
  assert.deepEqual(await drawnTexts(label({ marks: [{ start: 0, end: 1, color: "#00ff00" }] })), [["色", "#00ff00"], ["A", [0, 0, 100, 30]]]);
});

test("縦書きで回した文字も、回す前と同じ範囲のグラデーションで塗る", async () => {
  const [[, upright], [, rotated]] = await drawnTexts(label({}, { writingMode: "vertical" }));
  assert.deepEqual(upright, [0, 0, 100, 30]);
  const [startX, startY, endX, endY] = rotated as number[];
  // 回した座標では、右へ 100・下へ 30 の向きが、右へ 30・上へ 100 になる。
  assert.deepEqual([endX - startX, endY - startY], [30, -100]);
});

test("編集画面では、枠を範囲にした SVG のグラデーションで塗り、線の層は1色のまま描く", () => {
  const { canvas } = fakeCanvas();
  vi.stubGlobal("document", { createElement: () => canvas });
  const markup = (node: TextNode) => renderToStaticMarkup(<CanvasNode node={node} selectedId={null} interaction={canvasInteraction} />);
  const horizontal = markup(label({ marks: [{ start: 0, end: 1, color: "#00ff00" }] }));
  const vertical = markup(label({}, { writingMode: "vertical" }));
  const outlined = markup(label({}, { stroke: { color: "#123456", width: 1 } }));
  vi.unstubAllGlobals();
  assert.match(horizontal, /<linearGradient id="([^"]+)" x1="0" y1="0" x2="100" y2="30" gradientUnits="userSpaceOnUse">.*fill="#00ff00"[^>]*>色<.*fill="url\(#\1\)"[^>]*>A</);
  assert.match(vertical, /<linearGradient id="([^"]+)-1" href="#\1" gradientTransform="rotate\(-90\) translate\([^"]+\)"/);
  assert.equal(outlined.match(/<linearGradient/g)?.length, 1);
});

test("MCP・Undo・保存と再読込で保たれ、模様は拒否する", () => {
  const editor = agentEditor(documentOf(label({}, { color: "#111111" })));
  const request = (color: unknown) => dispatchAgentRequest(editor.api, "set_text_style", { id: "label", color });
  assert.deepEqual((responseData(request(gradient)).style as TextNode["style"]).color, gradient);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  const mapped = nodeOf(mapDocumentColors(editor.document, () => "#000000").children[0], "text").style.color as LinearFill;
  assert.deepEqual(mapped.stops.map(({ color }) => color), ["#000000", "#000000"]);
  assert.equal(nodeOf(undo(editor.history).present.children[0], "text").style.color, "#111111");
  assert.equal(request({ type: "pattern", pattern: "lines", spacing: 8, size: 1, angle: 0, color: "#000000", background: null }).ok, false);
  assert.equal(request({ ...gradient, end: gradient.start }).ok, false);
  assert.equal(solidTextColor(gradient), "#ff0000");
  assert.deepEqual(solidTextColor({ type: "palette", id: "pc" }), { type: "palette", id: "pc" });
});
