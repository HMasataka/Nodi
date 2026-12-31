import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test, vi } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { justifiedGaps } from "../src/rendering/justify.ts";
import { layoutVerticalText } from "../src/rendering/verticalLayout.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import type { TextNode } from "../src/document/types.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document as documentOf, frame, success, text } from "./support/factories.ts";
import { fakeCanvas, textContext } from "./support/fakeCanvas.ts";
import { layoutTextLines, measureTextSize } from "../src/rendering/textLayout.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

// 文字サイズ 10 なので、1文字は 10。枠の余白は 2。
type TextValues = Omit<Partial<TextNode>, "style"> & { style?: Partial<TextNode["style"]> };
const label = ({ style, ...values }: TextValues) => text({ id: "label", width: 59, height: 100, ...values, style: { fontSize: 10, lineHeight: 2, textAlign: "justify", ...style } });
const context = textContext(({ font }) => Number(font.match(/(\d+)px/)![1]));
const lines = (node: TextNode) => layoutTextLines(context, node).lines.map(({ fragments, width }) => [fragments.map((item) => `${item.text}+${item.spacing ?? 0}`).join("|"), width]);

test("広げるのは、日本語の文字の間と単語の間だけ", () => {
  const gaps = (content: string) => justifiedGaps([...content]).map((gap, index) => content[index] + (gap ? "_" : "")).join("");
  assert.equal(gaps("a cat is"), "a _cat _is");
  assert.equal(gaps("春はA4の紙"), "春_は_A4_の_紙");
  assert.equal(gaps("「春」 is"), "「_春_」 _is");
  assert.equal(gaps("  字下げ"), "  字_下_げ");
});

test("折り返した行は両端を枠にそろえ、段落の最後の行は justify-all だけがそろえる", () => {
  const content = "一二三四五六七\n八九";
  assert.deepEqual(lines(label({ content })), [["一二三四+1.25|五+0", 55], ["六七+0", 20], ["八九+0", 20]]);
  assert.deepEqual(lines(label({ content, style: { textAlign: "justify-all" } })), [["一二三四+1.25|五+0", 55], ["六+35|七+0", 55], ["八+35|九+0", 55]]);
  assert.deepEqual(lines(label({ content: "氏名", width: 104, style: { textAlign: "justify-all" } })), [["氏+80|名+0", 100]]);
  assert.deepEqual(lines(label({ content: "一", style: { textAlign: "justify-all" } })), [["一+0", 10]], "広げる所がなければ先頭に寄せる");
});

test("内容に合わせる幅は、広げる前の幅で求める", () => {
  assert.equal(measureTextSize(context, label({ content: "一二三", style: { textAlign: "justify-all" } })).width, 34);
});

test("編集画面と PNG は、同じ字間で同じ位置に描く", async () => {
  const node = label({ content: "一二三四五六七", marks: [{ start: 1, end: 3, underline: true }] });
  const drawn: [string, number, string][] = [];
  const { canvas, environment } = fakeCanvas({ letterSpacing: "0px", measureText: (value: string) => ({ width: value.length * 10, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) });
  const target = canvas.getContext() as unknown as { letterSpacing: string; fillText(value: string, x: number): void };
  target.fillText = (value, x) => { drawn.push([value, x, target.letterSpacing]); };
  vi.stubGlobal("document", { createElement: () => canvas });
  const markup = renderToStaticMarkup(<CanvasNode node={node} selectedId={null} interaction={canvasInteraction} />);
  vi.unstubAllGlobals();
  success(await renderSingleFramePng(frame({ width: 200, height: 100, children: [node] }), environment));
  assert.deepEqual(drawn, [["一", 2, "1.25px"], ["二三", 13.25, "1.25px"], ["四", 35.75, "1.25px"], ["五", 47, "0px"], ["六七", 2, "0px"]]);
  assert.match(markup, /<span style="letter-spacing:1.25px">一<\/span><span style="[^"]*underline[^"]*letter-spacing:1.25px">二三<\/span><span style="letter-spacing:1.25px">四<\/span>五</);
  assert.match(markup, /text-align:left/);
});

test("縦書きでは、上下の端にそろえる", () => {
  const tops = (textAlign: TextNode["style"]["textAlign"]) => layoutVerticalText(context, label({ content: "一二三", width: 40, height: 74, style: { writingMode: "vertical", textAlign } })).glyphs.map(({ y }) => y - 8.8);
  assert.deepEqual(tops("justify-all").map(Math.round), [2, 32, 62]);
  assert.deepEqual(tops("justify").map(Math.round), [2, 12, 22]);
});

test("MCP・Undo・保存と再読込で保たれる", () => {
  const editor = agentEditor(documentOf(label({ style: { textAlign: "left" } })));
  const response = dispatchAgentRequest(editor.api, "set_text_style", { id: "label", textAlign: "justify-all" });
  assert.equal((responseData(response).style as TextNode["style"]).textAlign, "justify-all");
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal((undo(editor.history).present.children[0] as TextNode).style.textAlign, "left");
});
