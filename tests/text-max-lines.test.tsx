import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { applyOverride } from "../src/document/overrides.ts";
import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { layoutVerticalText } from "../src/rendering/verticalLayout.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { textContext } from "./support/fakeCanvas.ts";
import type { TextNode } from "../src/document/types.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { createLayoutMeasure, layoutTextLines } from "../src/rendering/textLayout.ts";
import { document, success, text } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

// 文字サイズ 10・行高 2 なので、1文字は横に 10、1行は縦に 20。枠の余白は 2。
type TextValues = Omit<Partial<TextNode>, "style"> & { style?: Partial<TextNode["style"]> };
const label = ({ style, ...values }: TextValues) => text({ id: "label", width: 54, height: 100, ...values, style: { fontSize: 10, lineHeight: 2, ...style } });
const context = textContext(({ font }) => Number(font.match(/(\d+)px/)![1]));
const shown = (node: TextNode) => layoutTextLines(context, node).lines.map(({ fragments }) => fragments.map((fragment) => fragment.text).join("|"));

test("最大行数を超えたら、最後の行の末尾に「…」を付け、入らない文字は外す", () => {
  const content = "一二三四五六七八九十";
  assert.deepEqual(shown(label({ content })), ["一二三四五", "六七八九十"]);
  assert.deepEqual(shown(label({ content, style: { maxLines: 1 } })), ["一二三四…"]);
  assert.deepEqual(shown(label({ content, style: { maxLines: 2 } })), ["一二三四五", "六七八九十"], "収まれば付けない");
  assert.deepEqual(shown(label({ content: "一二\n三", style: { maxLines: 1 } })), ["一二…"], "余りがあれば文字を外さない");
  assert.deepEqual(shown(label({ content: "一\n\n二", style: { maxLines: 2 } })), ["一", "…"]);
  assert.deepEqual(shown(label({ content: "ab cd efg", width: 34, style: { maxLines: 1 } })), ["ab…"], "空白を残さない");
  assert.deepEqual(shown(label({ content: "一二", width: 14, style: { maxLines: 1 } })), ["…"], "狭すぎる枠でも終わる");
});

test("「…」は直前の文字の装飾で描く", () => {
  const { lines } = layoutTextLines(context, label({ content: "一二三四五六", marks: [{ start: 2, end: 6, underline: true }], style: { maxLines: 1 } }));
  assert.deepEqual(lines[0].fragments.map((fragment) => [fragment.text, fragment.mark?.underline === true]), [["一二", false], ["三四…", true]]);
});

test("内容に合わせる高さは、本文の行数と最大行数の少ないほうで求める", () => {
  const height = (maxLines?: number) => resolveDocumentLayout(document(label({ content: "一二三四五六七八九十甲乙", heightConstraint: { mode: "hug" }, style: { maxLines } })), { measure: createLayoutMeasure(context) }).children[0].height;
  assert.deepEqual([height(), height(5), height(2), height(1)], [64, 64, 44, 24]);
});

test("縦書きでは列の数を制限し、「…」を縦に描く", () => {
  const { glyphs, width } = layoutVerticalText(context, label({ content: "一二三四五六", width: 100, height: 54, style: { writingMode: "vertical", maxLines: 1 } }));
  assert.deepEqual(glyphs.map((glyph) => [glyph.text, glyph.rotated]), [["一", false], ["二", false], ["三", false], ["四", false], ["…", true]]);
  assert.equal(width, 24);
});

test("本文は変えずに保存し、MCP・Undo・上書きで付け外しできる", () => {
  const editor = agentEditor(document(label({ content: "一\n二" })));
  assert.doesNotMatch(success(serializeDocument(editor.document)), /maxLines/);
  const request = (maxLines: number | null) => dispatchAgentRequest(editor.api, "set_text_style", { id: "label", maxLines });
  const limited = responseData(request(1));
  assert.deepEqual([(limited.style as TextNode["style"]).maxLines, limited.content], [1, "一\n二"]);
  assert.match(renderToStaticMarkup(<CanvasNode node={editor.document.children[0]} selectedId={null} interaction={canvasInteraction} />), /一…</);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal("maxLines" in (undo(editor.history).present.children[0] as TextNode).style, false);
  assert.equal("maxLines" in (applyOverride(editor.document.children[0], { style: { maxLines: null } }) as TextNode).style, false);
  assert.equal("maxLines" in (responseData(request(null)).style as object), false);
  assert.deepEqual([0, 1.5].map((value) => request(value).ok), [false, false]);
});
