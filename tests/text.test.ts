import assert from "node:assert/strict";
import { test } from "vitest";

import { resolvedTextFont } from "../src/document/textFonts.ts";
import { addNode, createDocument, findNode, moveNode, setTextContent, setTextStyle } from "../src/document/commands/index.ts";
import { commit, createHistory, redo, undo } from "../src/document/history.ts";
import { defined, mistyped, nodeOf, success } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

test("フレーム内のテキストを編集・移動して保存・Undo / Redo できる", () => {
  const frame = success(addNode(createDocument(), { type: "frame", name: "画面", x: 0, y: 0, width: 400, height: 300 }));
  const text = success(addNode(frame.document, { type: "text", parentId: frame.node.id, name: "見出し", content: "Hello", x: 20, y: 50, width: 240, height: 48 }));
  const edited = success(setTextContent(text.document, text.node.id, "Hello\nNodi"));
  const moved = success(moveNode(edited, text.node.id, 30, 60));
  assert.equal(defined(findNode(moved, text.node.id)).name, "見出し");
  assert.equal(nodeOf(findNode(moved, text.node.id), "text").content, "Hello\nNodi");
  assert.deepEqual(success(parseDocument(success(serializeDocument(moved)))), moved);
  const history = commit(createHistory(text.document), edited);
  assert.equal(nodeOf(findNode(undo(history).present, text.node.id), "text").content, "Hello");
  assert.equal(nodeOf(findNode(redo(undo(history)).present, text.node.id), "text").content, "Hello\nNodi");
});

test("本文の空文字は有効で、欠落や別型は拒否する", () => {
  const created = success(addNode(createDocument(), { type: "text", x: 0, y: 0, width: 100, height: 40 }));
  assert.equal(nodeOf(created.node, "text").content, "テキスト");
  const empty = success(setTextContent(created.document, created.node.id, ""));
  assert.equal(nodeOf(findNode(empty, created.node.id), "text").content, "");
  const missing = { ...created.document, children: [{ ...created.node, content: undefined }] };
  assert.equal(parseDocument(JSON.stringify(missing)).type, "Failure");
  assert.equal(setTextContent(created.document, created.node.id, mistyped(42)).type, "Failure");
  assert.equal(setTextContent(created.document, "missing", "a").type, "Failure");
});

test("文字のサイズ・色・揃えは保存・Undo / Redo で維持され、不正値を拒否する", () => {
  const created = success(addNode(createDocument(), { type: "text", content: "見出し", x: 0, y: 0, width: 90, height: 30 }));
  const styled = success(setTextStyle(created.document, created.node.id, { fontSize: 24, color: "#aabbcc", textAlign: "center" }));
  assert.deepEqual(success(parseDocument(success(serializeDocument(styled)))), styled);
  const history = commit(createHistory(created.document), styled);
  assert.equal(nodeOf(findNode(undo(history).present, created.node.id), "text").style.fontSize, 16);
  assert.equal(nodeOf(findNode(redo(undo(history)).present, created.node.id), "text").style.textAlign, "center");
  for (const patch of [{ fontSize: 0 }, { color: "red" }, { textAlign: "diagonal" }]) {
    assert.equal(setTextStyle(created.document, created.node.id, mistyped(patch)).type, "Failure");
  }
});

test("省略した文字スタイルを補完し、フォントと太さの変更は保存・Undoできる", () => {
  const created = success(addNode(createDocument(), { type: "text", content: "Hello", x: 0, y: 0, width: 200, height: 48 }));
  const { fontFamily: _fontFamily, fontWeight: _fontWeight, lineHeight: _lineHeight, letterSpacing: _letterSpacing, ...style } = nodeOf(created.node, "text").style;
  const legacyNode = { ...created.node, style };
  const legacy = { version: 1, children: [legacyNode] };
  const loaded = success(parseDocument(JSON.stringify(legacy)));
  assert.deepEqual(success(parseDocument(success(serializeDocument(loaded)))), loaded);
  assert.deepEqual(resolvedTextFont(nodeOf(loaded.children[0], "text").style), resolvedTextFont(nodeOf(created.node, "text").style));

  const styled = success(setTextStyle(loaded, legacyNode.id, { fontFamily: "system", fontWeight: 700 }));
  assert.equal(nodeOf(findNode(styled, legacyNode.id), "text").style.fontFamily, "system");
  assert.equal(nodeOf(findNode(styled, legacyNode.id), "text").style.fontWeight, 700);
  assert.deepEqual(success(parseDocument(success(serializeDocument(styled)))), styled);
  const history = commit(createHistory(loaded), styled);
  assert.equal(nodeOf(findNode(undo(history).present, legacyNode.id), "text").style.fontFamily, "default");
  assert.equal(nodeOf(findNode(redo(undo(history)).present, legacyNode.id), "text").style.fontWeight, 700);
});

test("行高と負の字間は保存・Undo / Redo で維持し、省略値を補完する", () => {
  const created = success(addNode(createDocument(), { type: "text", content: "First\nSecond", x: 0, y: 0, width: 200, height: 70 }));
  assert.equal(nodeOf(created.node, "text").style.lineHeight, 1.4);
  assert.equal(nodeOf(created.node, "text").style.letterSpacing, 0);
  const legacy = { ...created.document, children: [{ ...created.node, style: { ...nodeOf(created.node, "text").style, lineHeight: undefined, letterSpacing: undefined } }] };
  const parsed = success(parseDocument(JSON.stringify(legacy)));
  assert.equal(nodeOf(parsed.children[0], "text").style.lineHeight, 1.4);
  const styled = success(setTextStyle(parsed, created.node.id, { lineHeight: 1.75, letterSpacing: -0.5 }));
  assert.equal(nodeOf(styled.children[0], "text").style.lineHeight, 1.75);
  assert.equal(nodeOf(styled.children[0], "text").style.letterSpacing, -0.5);
  assert.deepEqual(success(parseDocument(success(serializeDocument(styled)))), styled);
  const history = commit(createHistory(parsed), styled);
  assert.equal(nodeOf(findNode(undo(history).present, created.node.id), "text").style.lineHeight, 1.4);
  assert.equal(nodeOf(findNode(redo(undo(history)).present, created.node.id), "text").style.letterSpacing, -0.5);
});

test("行高のゼロ・負値と字間の非有限値を拒否し、元の文書を変更しない", () => {
  const created = success(addNode(createDocument(), { type: "text", x: 0, y: 0, width: 100, height: 40 }));
  for (const patch of [{ lineHeight: 0 }, { lineHeight: -1 }, { lineHeight: Infinity }, { lineHeight: NaN },
    { letterSpacing: Infinity }, { letterSpacing: NaN }, { letterSpacing: "wide" }]) {
    assert.equal(setTextStyle(created.document, created.node.id, mistyped(patch)).type, "Failure");
  }
  for (const patch of [{ lineHeight: 0 }, { lineHeight: -1 }, { letterSpacing: "wide" }]) {
    assert.equal(parseDocument(JSON.stringify({ ...created.document, children: [{ ...created.node, style: { ...nodeOf(created.node, "text").style, ...patch } }] })).type, "Failure");
  }
  assert.equal(nodeOf(created.document.children[0], "text").style.lineHeight, 1.4);
});

test("対応しないフォントや不正な太さは文書を変更せず拒否する", () => {
  const created = success(addNode(createDocument(), { type: "text", x: 0, y: 0, width: 100, height: 40 }));
  assert.equal(nodeOf(created.node, "text").style.fontFamily, "default");
  assert.equal(nodeOf(created.node, "text").style.fontWeight, 400);
  for (const patch of [{ fontFamily: "unknown" }, { fontWeight: 0 }, { fontWeight: 350 }, { fontWeight: 1000 }, { fontWeight: NaN }, { fontWeight: "700" }]) {
    assert.equal(setTextStyle(created.document, created.node.id, mistyped(patch)).type, "Failure");
  }
  for (const patch of [{ fontFamily: "unknown" }, { fontWeight: 350 }, { fontWeight: "700" }]) {
    assert.equal(parseDocument(JSON.stringify({ ...created.document, children: [{ ...created.node, style: { ...nodeOf(created.node, "text").style, ...patch } }] })).type, "Failure");
  }
  assert.equal(nodeOf(findNode(created.document, created.node.id), "text").style.fontWeight, 400);
});
