import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { checkLayout } from "../src/document/layoutCheck.ts";
import { createLayoutMeasure } from "../src/rendering/textLayout.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { layoutVerticalText } from "../src/rendering/verticalLayout.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import type { TextNode } from "../src/document/types.ts";
import { undo } from "../src/document/history.ts";
import { verticalCells } from "../src/document/verticalText.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document, frame, success, text } from "./support/factories.ts";
import { fakeCanvas, textContext } from "./support/fakeCanvas.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

// 文字サイズ 10・行高 2 なので、1文字は縦に 10、1行は横に 20。枠の余白は 2。
type TextValues = Omit<Partial<TextNode>, "style"> & { style?: Partial<TextNode["style"]> };
const vertical = ({ style, ...values }: TextValues) => text({ id: "label", width: 100, height: 54, ...values, style: { writingMode: "vertical", fontSize: 10, lineHeight: 2, ...style } });
const context = textContext(({ font }) => Number(font.match(/(\d+)px/)![1]) / 2);
const cells = (content: string) => verticalCells([...content].map((character, index) => ({ text: character, start: index, end: index + 1 })))
  .map(({ units, placement, shift }) => `${units.map((unit) => unit.text).join("")}:${placement}${shift ? `+${shift}` : ""}`);

test("文字ごとに、立てる・回す・右上へ寄せるを決める", () => {
  assert.deepEqual(cells("あー「。っ"), ["あ:upright", "ー:rotated", "「:rotated", "。:upright+0.6", "っ:upright+0.1"]);
  assert.deepEqual(cells("5月12日2026年A4"), ["5:upright", "月:upright", "12:upright", "日:upright", "2026:rotated", "年:upright", "A4:rotated"]);
  assert.deepEqual(cells("春 Hi"), ["春:upright", " :space", "Hi:rotated"]);
});

test("行は右から左へ進み、高さで折り返す。揃えは上・中央・下になる", () => {
  const { glyphs, width, height } = layoutVerticalText(context, vertical({ content: "一二三四五六七" }));
  assert.deepEqual(glyphs.map(({ text: character }) => character).join(""), "一二三四五六七");
  assert.deepEqual([...new Set(glyphs.map(({ x }) => x + 2.5))], [88, 68], "1行目は右端の余白から行の半分だけ内側");
  assert.equal(glyphs[5].y, glyphs[0].y);
  assert.deepEqual([width, height], [44, 54]);
  const top = (textAlign: "left" | "center" | "right") => layoutVerticalText(context, vertical({ content: "一二", style: { textAlign } })).runs[0].top;
  assert.deepEqual([top("left"), top("center"), top("right")], [2, 17, 32]);
  assert.equal(layoutVerticalText(context, vertical({ content: "一\n\n二" })).glyphs[1].x + 2.5, 48, "空の行も1行分あける");
});

test("内容に合わせる大きさは、幅を行数から、高さを一番長い行から求める", () => {
  const measure = createLayoutMeasure(context);
  const size = (node: TextNode, parent: Parameters<typeof frame>[0] = {}) => {
    const root = resolveDocumentLayout(document(frame({ width: 200, height: 200, ...parent, children: [node] })), { measure }).children[0];
    assert.ok(root.type === "frame");
    return [root.children[0].width, root.children[0].height];
  };
  const hug = { mode: "hug" as const };
  const long = vertical({ content: "一二三四五六七\n八", widthConstraint: hug, heightConstraint: hug });
  assert.deepEqual(size(long), [44, 74]);
  assert.deepEqual(size({ ...long, heightConstraint: { mode: "hug", max: 54 } }), [64, 54]);
  const stretched: TextNode = { ...long, heightConstraint: { mode: "fill" } };
  assert.deepEqual(size(stretched, { layoutMode: "horizontal", height: 54 }), [64, 54], "伸ばした高さで折り返した幅になる");
  assert.deepEqual(size(stretched, { layoutMode: "vertical", height: 54 }), [64, 54]);
});

test("編集画面と PNG は、同じ位置と向きに描く", async () => {
  const node = vertical({ content: "あー12", marks: [{ start: 0, end: 1, underline: true }, { start: 1, end: 2, code: true }] });
  const markup = renderToStaticMarkup(<CanvasNode node={node} selectedId={null} interaction={canvasInteraction} />);
  const shown = [...markup.matchAll(/transform="translate\(([\d.]+) ([\d.]+)\)( rotate\(90\))?"[^>]*>([^<]+)</g)].map(([, x, y, rotated, character]) => [character, Number(x), Number(y), Boolean(rotated)]);
  const painted: unknown[] = [];
  let origin: [number, number] = [0, 0];
  let rotated = false;
  const { environment } = fakeCanvas({
    letterSpacing: "0px", measureText: (value: string) => ({ width: [...value].length * 6 }), save() {}, rotate() { rotated = true; },
    restore() { rotated = false; }, translate(x: number, y: number) { origin = [x, y]; },
    fillText(character: string, x: number, y: number) { painted.push(rotated ? [character, ...origin, true] : [character, x, y, false]); },
  });
  success(await renderSingleFramePng(frame({ width: 100, height: 54, children: [{ ...node, x: 0, y: 0 }] }), environment));
  assert.deepEqual(painted, shown);
  assert.equal(shown.length, 3);
  assert.match(markup, /<line x1="94" x2="94" y1="2" y2="12"/);
  assert.match(markup, /<rect x="83" y="12" width="10" height="10"/);
});

test("文字の切れの検査は、縦書きの範囲で調べる", () => {
  const checked = success(checkLayout(document(frame({ id: "page", width: 200, height: 200, children: [vertical({ width: 30, content: "一二三四五六七" })] })), "page", createLayoutMeasure(context)));
  assert.deepEqual(checked.clippedTexts.map(({ hiddenWidth, hiddenHeight }) => [hiddenWidth, hiddenHeight]), [[12, 0]]);
});

test("MCP から切り替えられ、Undo と保存・再読込で保たれる。横書きの保存内容は変わらない", () => {
  const editor = agentEditor(document(text({ id: "label" })));
  const before = success(serializeDocument(editor.document));
  assert.doesNotMatch(before, /writingMode/);
  responseData(dispatchAgentRequest(editor.api, "set_text_style", { id: "label", writingMode: "vertical" }));
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.match(success(serializeDocument(editor.document)), /"writingMode": "vertical"/);
  assert.equal(success(serializeDocument(undo(editor.history).present)), before);
  assert.equal(dispatchAgentRequest(editor.api, "set_text_style", { id: "label", writingMode: "diagonal" }).ok, false);
});
