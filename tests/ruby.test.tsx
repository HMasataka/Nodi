import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { fitRuby } from "../src/rendering/ruby.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector";
import { inspectorHandlers } from "./support/handlers.ts";
import { layoutVerticalText } from "../src/rendering/verticalLayout.ts";
import { missingCharacters } from "../src/document/fontCharacters.ts";
import { textContext } from "./support/fakeCanvas.ts";
import type { TextNode } from "../src/document/types.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document as documentOf, nodeOf, success, text } from "./support/factories.ts";
import { layoutTextLines, placedRubies, textLineHeight } from "../src/rendering/textLayout.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";
import { patchTextMarks, remapTextMarks, textMarkIssue } from "../src/document/textMarks.ts";

// 文字サイズ 10 なので、1文字は 10、ルビの1文字は 5。枠の余白は 2。
type TextValues = Omit<Partial<TextNode>, "style"> & { style?: Partial<TextNode["style"]> };
const label = ({ style, ...values }: TextValues) => text({ id: "label", width: 104, height: 100, ...values, style: { fontSize: 10, lineHeight: 2, ...style } });
const context = textContext(({ font }) => Number(font.match(/([\d.]+)px/)![1]));
const lineTexts = (node: TextNode) => layoutTextLines(context, node).lines.map(({ fragments }) => fragments.map((item) => item.text).join(""));

test("ルビは親文字の幅に広げて並べ、長いルビでは親文字の間を広げる", () => {
  assert.deepEqual(fitRuby({ length: 20, count: 2 }, { length: 10, text: "かん" }), { length: 20, baseGap: 0, rubyGap: 5, start: 2.5 });
  assert.deepEqual(fitRuby({ length: 10, count: 1 }, { length: 20, text: "うけたま" }), { length: 20, baseGap: 10, rubyGap: 0, start: 0 });
  assert.deepEqual(fitRuby({ length: 20, count: 2 }, { length: 10, text: "AI" }), { length: 20, baseGap: 0, rubyGap: 0, start: 5 }, "欧文は離さず中央に置く");
});

test("ルビの付いた範囲の途中では改行せず、枠より長いときだけ分ける", () => {
  assert.deepEqual(lineTexts(label({ content: "一二三四五", width: 44, marks: [{ start: 3, end: 5, ruby: "しご" }] })), ["一二三", "四五"]);
  const long = label({ content: "一二三四", width: 24, marks: [{ start: 0, end: 4, ruby: "いにさし" }] });
  assert.deepEqual(layoutTextLines(context, long).lines.map(({ fragments }) => fragments.map((item) => item.ruby?.text)), [["いに"], ["さし"]]);
});

test("上に重なる行だけ、足りない分だけ高くする", () => {
  const heights = (lineHeight: number) => {
    const node = label({ content: "一\n二\n三", marks: [{ start: 2, end: 3, ruby: "に" }], style: { lineHeight } });
    return layoutTextLines(context, node).lines.map((line) => textLineHeight(node, line));
  };
  assert.deepEqual(heights(2), [20, 20, 20]);
  const [first, second, third] = heights(1);
  assert.deepEqual([first, third], [10, 10]);
  assert.ok(second > 10 && second <= 15.5, String(second));
});

test("横書きは文字の上、縦書きは文字の右に置く", () => {
  const node = label({ content: "一二三", marks: [{ start: 1, end: 2, ruby: "に" }], style: { textAlign: "right" } });
  const [ruby] = placedRubies(context, node, layoutTextLines(context, node).lines);
  assert.deepEqual([ruby.text, ruby.x, ruby.fontSize], ["に", 84.5, 5].map((value, index) => index === 1 ? 82 + 2.5 : value));
  const { glyphs } = layoutVerticalText(context, { ...node, style: { ...node.style, writingMode: "vertical" } });
  const [base, above] = [glyphs.find(({ text: value }) => value === "二")!, glyphs.find((glyph) => glyph.ruby)!];
  assert.equal(above.x, base.x + 10);
});

test("範囲の一部だけの装飾は全体に付き、ルビだけを外せる", () => {
  const marks = patchTextMarks([], 0, 2, { ruby: "かんじ" });
  assert.deepEqual(marks, [{ start: 0, end: 2, ruby: "かんじ" }]);
  assert.deepEqual(patchTextMarks(marks, 1, 2, { underline: true }), [{ start: 0, end: 2, ruby: "かんじ", underline: true }]);
  assert.deepEqual(patchTextMarks([{ start: 0, end: 2, ruby: "かんじ", underline: true }], 0, 1, { ruby: null }), [{ start: 0, end: 2, underline: true }]);
  assert.deepEqual(patchTextMarks(marks, 1, 3, { ruby: "じ" }), [{ start: 1, end: 3, ruby: "じ" }], "重なるルビは置き換える");
  assert.deepEqual(patchTextMarks(marks, 2, 4, { ruby: "かんじ" }).length, 2, "隣の同じルビとはつなげない");
  for (const content of ["漢の字", "漢"]) assert.deepEqual(remapTextMarks("漢字", content, marks).map(({ ruby }) => ruby), ["かんじ"], "本文を編集しても範囲は割れない");
  for (const ruby of ["", " ", "か\nん"]) assert.ok(textMarkIssue("漢字", [{ start: 0, end: 2, ruby }]), JSON.stringify(ruby));
});

test("プロパティの欄、MCP、Undo、保存と再読込、字形の不足の検出で使える", () => {
  const editor = agentEditor(documentOf(label({ content: "漢字" })));
  assert.match(renderToStaticMarkup(<Inspector {...inspectorHandlers} selected={label({ content: "漢字" })} />), /ルビ/);
  const marks = [{ start: 0, end: 2, ruby: "かんじ" }];
  assert.deepEqual(responseData(dispatchAgentRequest(editor.api, "set_text_marks", { id: "label", marks })).marks, marks);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal(nodeOf(undo(editor.history).present.children[0], "text").marks, undefined);
  assert.equal(missingCharacters(label({ content: "漢字", marks }), []), "");
});
