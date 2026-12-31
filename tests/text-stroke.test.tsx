import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { mapDocumentColors } from "../src/document/colorRef.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import type { TextNode } from "../src/document/types.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document as documentOf, frame, nodeOf, success, text } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const stroke = { color: "#d62828", width: 3 };
const label = (style: Partial<TextNode["style"]> = {}) => nodeOf(text({ id: "label", width: 100, height: 60, content: "一\n二", style: { stroke, ...style } }), "text");

async function commands(node: TextNode): Promise<unknown[][]> {
  const drawn: unknown[][] = [];
  const { environment } = fakeCanvas({
    rect: (...values: number[]) => { drawn.push(["rect", ...values]); },
    strokeText(value: string) { drawn.push(["stroke", value, this.strokeStyle, this.lineWidth, this.lineJoin]); },
    fillText: (value: string) => { drawn.push(["fill", value]); },
  });
  success(await renderSingleFramePng(frame({ width: 200, height: 100, clipContent: false, style: { fill: null, stroke: null }, children: [node] }), environment));
  return drawn.filter(([name, x]) => name !== "rect" || (x as number) < 0);
}

test("PNG では、すべての文字の線を先に描き、線の太さだけ枠の外まで描く", async () => {
  const expected = [["rect", -3, -3, 106, 66], ["stroke", "一", "#d62828", 6, "round"], ["stroke", "二", "#d62828", 6, "round"], ["fill", "一"], ["fill", "二"]];
  assert.deepEqual(await commands(label()), expected);
  assert.deepEqual(await commands(label({ writingMode: "vertical" })), expected);
  for (const none of [null, { color: "#d62828", width: 0 }]) assert.deepEqual(await commands(label({ stroke: none })), [["fill", "一"], ["fill", "二"]]);
});

test("編集画面でも、線の層の上に塗りの層を重ねる", () => {
  const markup = (node: TextNode) => renderToStaticMarkup(<CanvasNode node={node} selectedId={null} interaction={canvasInteraction} />);
  assert.match(markup(label()), /clip-path:inset\(-3px\)"><span class="canvas-text-lines" aria-hidden="true"[^>]*-webkit-text-stroke:6px #d62828.*<span class="canvas-text-lines" style/);
  assert.match(markup(label({ writingMode: "vertical" })), /<text fill="none" stroke="#d62828" stroke-width="6" stroke-linejoin="round".*<text fill="#/);
  assert.doesNotMatch(markup(label({ stroke: null })), /canvas-text-layers|text-stroke/);
});

test("MCP・Undo・保存と再読込で保たれ、色の一括変更も線に効く", () => {
  const editor = agentEditor(documentOf(label({ stroke: null })));
  const request = (value: unknown) => dispatchAgentRequest(editor.api, "set_text_style", { id: "label", stroke: value });
  assert.deepEqual((responseData(request(stroke)).style as TextNode["style"]).stroke, stroke);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.deepEqual(nodeOf(mapDocumentColors(editor.document, () => "#000000").children[0], "text").style.stroke, { color: "#000000", width: 3 });
  assert.equal(nodeOf(undo(editor.history).present.children[0], "text").style.stroke, null);
  assert.equal(request({ color: "#d62828", width: -1 }).ok, false);
  assert.equal((responseData(request(null)).style as TextNode["style"]).stroke, null);
  assert.doesNotMatch(success(serializeDocument(editor.document)), /"stroke"/);
});
