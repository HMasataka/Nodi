import assert from "node:assert/strict";
import { test } from "vitest";

import { rangeHasMark } from "../src/document/textMarks.ts";
import { TEXT_PADDING } from "../src/document/textLayout.ts";
import { textContext } from "./support/fakeCanvas.ts";
import type { TextMark } from "../src/document/types.ts";
import { addNode, createDocument, findNode, setTextContent, setTextMarkRange, setTextMarks } from "../src/document/commands/index.ts";
import { commit, createHistory, redo, undo } from "../src/document/history.ts";
import { defined, mistyped, nodeOf, success, text } from "./support/factories.ts";
import { layoutTextLines, measureTextSize, textLineHeight } from "../src/rendering/textLayout.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

test("装飾範囲は一つの本文内に保存され、Undo / Redo と旧文書を維持する", () => {
  const created = success(addNode(createDocument(), { type: "text", content: "Hello 👩‍💻 world\nNext", x: 0, y: 0, width: 240, height: 80 }));
  const marks: TextMark[] = [{ start: 6, end: 11, code: true }, { start: 12, end: 17, color: "#0969da", underline: true, fontWeight: 700 }];
  const styled = success(setTextMarks(created.document, created.node.id, marks));
  assert.deepEqual(nodeOf(findNode(styled, created.node.id), "text").marks, marks);
  assert.deepEqual(success(parseDocument(success(serializeDocument(styled)))), styled);
  const history = commit(createHistory(created.document), styled);
  assert.equal(nodeOf(findNode(undo(history).present, created.node.id), "text").marks, undefined);
  assert.deepEqual(nodeOf(findNode(redo(undo(history)).present, created.node.id), "text").marks, marks);
  assert.equal(nodeOf(success(parseDocument(success(serializeDocument(created.document)))).children[0], "text").marks, undefined);
  marks[0].start = 0;
  assert.equal(defined(nodeOf(findNode(styled, created.node.id), "text").marks)[0].start, 6);
});

test("重複・逆順・文字の途中・空の装飾・不正なスタイルを文書を変えず拒否する", () => {
  const created = success(addNode(createDocument(), { type: "text", content: "A👩‍💻B", x: 0, y: 0, width: 100, height: 40 }));
  const invalid = [
    [{ start: 1, end: 3, color: "#123456" }],
    [{ start: 0, end: 4, underline: true }, { start: 1, end: 6, code: true }],
    [{ start: 6, end: 7, code: true }, { start: 0, end: 1, underline: true }],
    [{ start: 0, end: 0, code: true }],
    [{ start: 0, end: 1 }],
    [{ start: 0, end: 1, color: "red" }],
    [{ start: 0, end: 1, fontWeight: 350 }],
    [{ start: 0, end: 1, underline: false }],
  ];
  for (const marks of invalid) {
    assert.equal(setTextMarks(created.document, created.node.id, mistyped(marks)).type, "Failure");
    assert.equal(parseDocument(JSON.stringify({ ...created.document, children: [{ ...created.node, marks }] })).type, "Failure");
  }
  assert.equal(nodeOf(findNode(created.document, created.node.id), "text").marks, undefined);
});

test("本文の挿入・置換・削除で変更箇所の前後の装飾範囲を維持する", () => {
  const created = success(addNode(createDocument(), { type: "text", content: "A👩‍💻B world", x: 0, y: 0, width: 180, height: 40 }));
  const styled = success(setTextMarks(created.document, created.node.id, [
    { start: 1, end: 6, code: true }, { start: 8, end: 13, color: "#0969da" },
  ]));
  const inserted = success(setTextContent(styled, created.node.id, "Hi A👩‍💻B world"));
  assert.deepEqual(nodeOf(findNode(inserted, created.node.id), "text").marks, [
    { start: 4, end: 9, code: true }, { start: 11, end: 16, color: "#0969da" },
  ]);
  const replaced = success(setTextContent(inserted, created.node.id, "Hi A🧑‍💻B world"));
  assert.deepEqual(nodeOf(findNode(replaced, created.node.id), "text").marks, nodeOf(findNode(inserted, created.node.id), "text").marks);
  const deleted = success(setTextContent(replaced, created.node.id, "Hi AB world"));
  assert.deepEqual(nodeOf(findNode(deleted, created.node.id), "text").marks, [{ start: 6, end: 11, color: "#0969da" }]);
  assert.equal(defined(nodeOf(success(parseDocument(success(serializeDocument(deleted)))).children[0], "text").marks)[0].start, 6);
});

test("改行と結合絵文字をまたぐ装飾は両方の行へ引き継ぐ", () => {
  const created = success(addNode(createDocument(), { type: "text", content: "A👩‍💻\nB", x: 0, y: 0, width: 120, height: 60 }));
  const styled = success(setTextMarks(created.document, created.node.id, [{ start: 1, end: 8, color: "#0969da" }]));
  const ctx = textContext();
  const lines = layoutTextLines(ctx, nodeOf(styled.children[0], "text")).lines;
  assert.deepEqual(lines.map(({ fragments }) => fragments.map(({ text }) => text)), [["A", "👩‍💻"], ["B"]]);
  assert.equal(defined(lines[0].fragments[1].mark).color, "#0969da");
  assert.equal(defined(lines[1].fragments[0].mark).color, "#0969da");
});

test("装飾中への挿入はスタイルを継ぎ、太さの違いで行の折り返しも変わる", () => {
  const created = success(addNode(createDocument(), { type: "text", content: "Hello world", x: 0, y: 0, width: 95, height: 60 }));
  const marks = [{ start: 6, end: 11, fontWeight: 700 }];
  const styled = success(setTextMarks(created.document, created.node.id, marks));
  const ctx = textContext(({ font }) => font.startsWith("700 ") ? 10 : 8);
  assert.deepEqual(layoutTextLines(ctx, nodeOf(created.node, "text")).lines.map(({ fragments }) => fragments.map(({ text }) => text).join("")), ["Hello world"]);
  assert.deepEqual(layoutTextLines(ctx, nodeOf(styled.children[0], "text")).lines.map(({ fragments }) => fragments.map(({ text }) => text).join("")), ["Hello", "world"]);

  const middle = success(setTextMarks(created.document, created.node.id, [{ start: 1, end: 4, color: "#0969da" }]));
  const inserted = success(setTextContent(middle, created.node.id, "HelXlo world"));
  assert.deepEqual(nodeOf(inserted.children[0], "text").marks, [{ start: 1, end: 5, color: "#0969da" }]);
});

test("選択範囲への装飾は既存の色や下線を残して分割し、解除後は隣接範囲を結合する", () => {
  const created = success(addNode(createDocument(), { type: "text", content: "Hello world", x: 0, y: 0, width: 180, height: 40 }));
  const linked = success(setTextMarks(created.document, created.node.id, [{ start: 6, end: 11, color: "#0969da", underline: true }]));
  const bold = success(setTextMarkRange(linked, created.node.id, { content: "Hello world", start: 0, end: 5, patch: { fontWeight: 700 } }));
  const code = success(setTextMarkRange(bold, created.node.id, { content: "Hello world", start: 3, end: 8, patch: { code: true } }));
  assert.deepEqual(nodeOf(findNode(code, created.node.id), "text").marks, [
    { start: 0, end: 3, fontWeight: 700 },
    { start: 3, end: 5, fontWeight: 700, code: true },
    { start: 5, end: 6, code: true },
    { start: 6, end: 8, color: "#0969da", underline: true, code: true },
    { start: 8, end: 11, color: "#0969da", underline: true },
  ]);
  const marks = defined(nodeOf(findNode(code, created.node.id), "text").marks);
  assert.equal(rangeHasMark(marks, 3, 8, (mark) => mark?.code === true), true);
  assert.equal(rangeHasMark(marks, 2, 8, (mark) => mark?.code === true), false);
  const cleared = success(setTextMarkRange(code, created.node.id, { content: "Hello world", start: 3, end: 8, patch: { code: false } }));
  assert.deepEqual(nodeOf(findNode(cleared, created.node.id), "text").marks, [
    { start: 0, end: 5, fontWeight: 700 }, { start: 6, end: 11, color: "#0969da", underline: true },
  ]);
  const noColor = success(setTextMarkRange(cleared, created.node.id, { content: "Hello world", start: 6, end: 11, patch: { color: null } }));
  assert.deepEqual(nodeOf(findNode(noColor, created.node.id), "text").marks?.[1], { start: 6, end: 11, underline: true });
  const noUnderline = success(setTextMarkRange(noColor, created.node.id, { content: "Hello world", start: 6, end: 11, patch: { underline: false } }));
  assert.deepEqual(nodeOf(findNode(noUnderline, created.node.id), "text").marks, [{ start: 0, end: 5, fontWeight: 700 }]);
  assert.equal(defined(nodeOf(success(parseDocument(success(serializeDocument(noUnderline)))).children[0], "text").marks).length, 1);
});

test("未確定の本文と装飾を一操作で確定し、範囲の不正入力では履歴を変えない", () => {
  const created = success(addNode(createDocument(), { type: "text", content: "A👩‍💻B", x: 0, y: 0, width: 180, height: 40 }));
  const invalid = setTextMarkRange(created.document, created.node.id,
    { content: "Hi A👩‍💻B", start: 5, end: 9, patch: { underline: true } });
  assert.equal(invalid.type, "Failure");
  assert.equal(nodeOf(created.document.children[0], "text").content, "A👩‍💻B");
  const changed = success(setTextMarkRange(created.document, created.node.id,
    { content: "Hi A👩‍💻B", start: 4, end: 9, patch: { color: "#0969da" } }));
  assert.deepEqual(nodeOf(changed.children[0], "text").marks, [{ start: 4, end: 9, color: "#0969da" }]);
  const history = commit(createHistory(created.document), changed);
  assert.equal(history.past.length, 1);
  assert.equal(nodeOf(findNode(undo(history).present, created.node.id), "text").content, "A👩‍💻B");
  assert.deepEqual(nodeOf(findNode(redo(undo(history)).present, created.node.id), "text").marks, nodeOf(changed.children[0], "text").marks);
});

test("選んだ範囲の文字サイズと書体を設定・解除でき、保存しても保たれる", () => {
  const created = success(addNode(createDocument(), { type: "text", content: "6,269円", x: 0, y: 0, width: 180, height: 40 }));
  const range = { content: "6,269円", start: 5, end: 6 };
  const styled = success(setTextMarkRange(created.document, created.node.id, { ...range, patch: { fontSize: 10, fontFamily: "serif" } }));
  assert.deepEqual(nodeOf(styled.children[0], "text").marks, [{ start: 5, end: 6, fontSize: 10, fontFamily: "serif" }]);
  assert.deepEqual(success(parseDocument(success(serializeDocument(styled)))), styled);
  const cleared = success(setTextMarkRange(styled, created.node.id, { ...range, patch: { fontSize: null } }));
  assert.deepEqual(nodeOf(cleared.children[0], "text").marks, [{ start: 5, end: 6, fontFamily: "serif" }]);
  for (const patch of [{ fontSize: 0 }, { fontSize: Number.NaN }, { fontFamily: "" }, { fontFamily: "Unknown" }]) {
    assert.equal(setTextMarkRange(created.document, created.node.id, { ...range, patch }).type, "Failure");
    assert.equal(setTextMarks(created.document, created.node.id, [{ start: 5, end: 6, ...patch }]).type, "Failure");
    assert.equal(parseDocument(JSON.stringify({ ...created.document, children: [{ ...created.node, marks: [{ start: 5, end: 6, ...patch }] }] })).type, "Failure");
  }
});

test("行の高さはその行で一番大きい文字に合わせ、折り返しと内容に合わせる高さも変わる", () => {
  const ctx = textContext(({ font }) => Number(font.match(/(\d+)px/)![1]) / 2);
  const node = text({ width: 104, height: 100, content: "aaaa bbbb\ncc\ndd", style: { fontSize: 20, lineHeight: 1.5 }, marks: [{ start: 5, end: 9, fontSize: 40 }, { start: 13, end: 15, fontSize: 10 }] });
  const { lines } = layoutTextLines(ctx, node);
  assert.deepEqual(lines.map(({ fragments }) => fragments.map((fragment) => fragment.text).join("")), ["aaaa", "bbbb", "cc", "dd"]);
  assert.deepEqual(lines.map((line) => textLineHeight(node, line)), [30, 60, 30, 15]);
  assert.equal(measureTextSize(ctx, node, node.width).height, 135 + TEXT_PADDING * 2);
});
