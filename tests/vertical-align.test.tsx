import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { checkLayout } from "../src/document/layoutCheck.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { layoutVerticalText } from "../src/rendering/verticalLayout.ts";
import { measureTextIconAlignment } from "../src/document/commands/index.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { createLayoutMeasure, measureTextSize } from "../src/rendering/textLayout.ts";
import { document, frame, rectangle, success, text } from "./support/factories.ts";
import { fakeCanvas, textContext } from "./support/fakeCanvas.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";
import { type TextNode, VERTICAL_ALIGNS, type VerticalAlign } from "../src/document/types.ts";

// 文字サイズ 10・行高 2 なので1行は 20。枠の余白は 2。
type TextValues = Omit<Partial<TextNode>, "style"> & { style?: Partial<TextNode["style"]> };
const label = (verticalAlign: VerticalAlign, { style, ...values }: TextValues = {}) =>
  text({ id: "label", width: 100, height: 84, content: "一\n二", ...values, style: { fontSize: 10, lineHeight: 2, verticalAlign, ...style } });
const context = textContext(({ font }) => Number(font.match(/(\d+)px/)![1]));
const tops = (values?: TextValues) => VERTICAL_ALIGNS.map((align) => {
  const markup = renderToStaticMarkup(<CanvasNode node={label(align, values)} selectedId={null} interaction={canvasInteraction} />);
  return Number(markup.match(/canvas-text-lines" style="inset:([\d.]+)px/)![1]);
});

test("行のまとまりを枠の上・中央・下に置き、枠に収まらなければどれでも上端から描く", () => {
  assert.deepEqual(tops(), [2, 22, 42]);
  assert.deepEqual(tops({ height: 44 }), [2, 2, 2]);
  assert.deepEqual(tops({ height: 20 }), [2, 2, 2]);
  assert.deepEqual(tops({ height: 84, content: "一" }), [2, 32, 62]);
});

test("PNG も編集画面と同じ高さから描く", async () => {
  const baselines = await Promise.all(VERTICAL_ALIGNS.map(async (align) => {
    const drawn: number[] = [];
    const { environment } = fakeCanvas({ measureText: (value: string) => ({ width: value.length * 10, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }),
      fillText: (_value: string, _x: number, y: number) => { drawn.push(y); } });
    success(await renderSingleFramePng(frame({ width: 200, height: 200, children: [label(align)] }), environment));
    return drawn;
  }));
  assert.deepEqual(baselines, [[15, 35], [35, 55], [55, 75]]);
});

test("縦書きでは、行のまとまりを右・中央・左に置く", () => {
  const centers = (width: number) => VERTICAL_ALIGNS.map((align) => layoutVerticalText(context, label(align, { width, style: { writingMode: "vertical" } })).runs[0].center);
  assert.deepEqual(centers(104), [92, 62, 32]);
  assert.deepEqual(centers(30), [18, 18, 18], "収まらなければ、どれでも右端の行から描く");
});

test("ベースライン・アイコンとの中心合わせ・配置の検査も、動いた行の位置を使う", () => {
  const baseline = (align: VerticalAlign) => measureTextSize(context, label(align), 100).baseline!;
  assert.equal(baseline("bottom") - baseline("top"), 40);
  const icon = rectangle({ id: "icon", x: 120, y: 0, width: 20, height: 20 });
  const textY = (align: VerticalAlign) => success(measureTextIconAlignment(document(label(align, { content: "一" }), icon), ["label", "icon"])).textY;
  assert.deepEqual(VERTICAL_ALIGNS.map(textY), [12, 42, 72]);
  const overlaps = (align: VerticalAlign) => success(checkLayout(document(frame({ id: "page", width: 200, height: 200, children: [
    label(align), text({ id: "below", y: 60, width: 100, height: 24, content: "三", style: { fontSize: 10, lineHeight: 2 } }),
  ] })), "page", createLayoutMeasure(context))).overlappingTexts.length;
  assert.deepEqual(VERTICAL_ALIGNS.map(overlaps), [0, 0, 1]);
});

test("既定は上で保存時に省き、MCP・Undo・保存と再読込で保たれる", () => {
  const editor = agentEditor(document(label("top")));
  assert.doesNotMatch(success(serializeDocument(editor.document)), /verticalAlign/);
  const request = (verticalAlign: string) => dispatchAgentRequest(editor.api, "set_text_style", { id: "label", verticalAlign });
  assert.equal((responseData(request("middle")).style as TextNode["style"]).verticalAlign, "middle");
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal((undo(editor.history).present.children[0] as TextNode).style.verticalAlign, "top");
  assert.equal(request("center").ok, false);
});
