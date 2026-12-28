import assert from "node:assert/strict";
import { test } from "vitest";

import { addNode, createDocument, findNode, setFrameStyle, setImageStyle, setNodeStyle } from "../src/document/commands/index.ts";
import { commit, createHistory, redo, undo } from "../src/document/history.ts";
import { corners, document, image, mistyped, nodeOf, success } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

test("矩形の塗り・線・角丸を編集して保存し、Undo / Redo できる", () => {
  const { document, node } = success(addNode(createDocument(), { type: "rectangle", x: 0, y: 0, width: 100, height: 50 }));
  const edited = success(setNodeStyle(document, node.id, { fill: "#123456", stroke: { color: "#abcdef", width: 3 }, cornerRadii: corners(12) }));
  assert.deepEqual(success(parseDocument(success(serializeDocument(edited)))), edited);
  const history = commit(createHistory(document), edited);
  assert.equal(nodeOf(undo(history).present.children[0], "rectangle").style.fill, "#f3d9c8");
  assert.deepEqual(nodeOf(redo(undo(history)).present.children[0], "rectangle").style.cornerRadii, corners(12));
});

test("画像の角丸パッチは独立に保持し、不正な角・対象を拒否する", () => {
  const original = document(image());
  const radii = { topLeft: 1, topRight: 2, bottomRight: 3, bottomLeft: 4 };
  const edited = success(setImageStyle(original, "image", { cornerRadii: radii }));
  const frame = success(addNode(createDocument(), { type: "frame", x: 0, y: 0, width: 10, height: 10 }));
  const rectangle = success(addNode(createDocument(), { type: "rectangle", x: 0, y: 0, width: 10, height: 10 }));
  radii.topLeft = 99;
  assert.equal(nodeOf(edited.children[0], "image").style.cornerRadii.topLeft, 1);
  assert.deepEqual(nodeOf(original.children[0], "image").style.cornerRadii, corners(0));
  assert.deepEqual(success(parseDocument(success(serializeDocument(edited)))), edited);
  assert.equal(setImageStyle(original, "missing", { cornerRadii: corners(2) }).type, "Failure");
  for (const bad of [corners(-1), corners(Infinity), { ...corners(0), bottomRight: NaN }, { topLeft: 1 }]) {
    assert.equal(setImageStyle(original, "image", { cornerRadii: mistyped(bad) }).type, "Failure");
    assert.equal(setFrameStyle(frame.document, frame.node.id, { cornerRadii: mistyped(bad) }).type, "Failure");
    assert.equal(setNodeStyle(rectangle.document, rectangle.node.id, { cornerRadii: mistyped(bad) }).type, "Failure");
  }
});

test("不正なスタイルを拒否し、図形用コマンドはフレームを変更しない", () => {
  const rectangle = success(addNode(createDocument(), { type: "rectangle", x: 0, y: 0, width: 100, height: 50 }));
  for (const patch of [{ fill: "red" }, { stroke: { color: "#xyzxyz", width: 1 } }, { stroke: { color: "#ffffff", width: -1 } }, { cornerRadii: corners(Infinity) }]) {
    assert.equal(setNodeStyle(rectangle.document, rectangle.node.id, patch).type, "Failure");
  }
  const frame = success(addNode(rectangle.document, { type: "frame", x: 0, y: 0, width: 300, height: 200 }));
  assert.equal(setNodeStyle(frame.document, frame.node.id, { fill: "#ffffff" }).type, "Failure");
  assert.equal(nodeOf(rectangle.document.children[0], "rectangle").style.fill, "#f3d9c8");
});

test("入れ子フレームの背景とはみ出し表示を保存し、Undo / Redo できる", () => {
  const outer = success(addNode(createDocument(), { type: "frame", x: 0, y: 0, width: 300, height: 200 }));
  const inner = success(addNode(outer.document, { type: "frame", parentId: outer.node.id, x: 20, y: 30, width: 100, height: 90 }));
  assert.equal(nodeOf(inner.node, "frame").style.fill, "#ffffff");
  assert.equal(nodeOf(inner.node, "frame").clipContent, true);
  const edited = success(setFrameStyle(inner.document, inner.node.id, { fill: "#123456", clipContent: false }));
  assert.deepEqual(success(parseDocument(success(serializeDocument(edited)))), edited);
  const history = commit(createHistory(inner.document, true), edited);
  assert.equal(nodeOf(findNode(undo(history).present, inner.node.id), "frame").style.fill, "#ffffff");
  assert.equal(nodeOf(findNode(redo(undo(history)).present, inner.node.id), "frame").clipContent, false);
  assert.equal(nodeOf(findNode(inner.document, inner.node.id), "frame").clipContent, true);
});

test("不正なフレーム設定と欠落した保存項目を拒否する", () => {
  const frame = success(addNode(createDocument(), { type: "frame", x: 0, y: 0, width: 100, height: 100 }));
  const rectangle = success(addNode(frame.document, { type: "rectangle", x: 0, y: 0, width: 30, height: 30 }));
  for (const patch of [{ fill: "red" }, { fill: "#12345g" }, { fill: 0 }, { clipContent: "false" }, { clipContent: 0 }, { clipContent: null }]) {
    assert.equal(setFrameStyle(rectangle.document, frame.node.id, mistyped(patch)).type, "Failure");
  }
  assert.equal(setFrameStyle(rectangle.document, rectangle.node.id, { fill: "#abcdef" }).type, "Failure");
  assert.equal(setFrameStyle(rectangle.document, "missing", { clipContent: true }).type, "Failure");
  for (const patch of [{ style: undefined }, { style: { ...nodeOf(frame.node, "frame").style, fill: "invalid" } }, { clipContent: "yes" }]) {
    const invalid = { ...frame.node, ...patch };
    assert.equal(serializeDocument(document(mistyped(invalid))).type, "Failure");
  }
  assert.equal(nodeOf(findNode(rectangle.document, frame.node.id), "frame").style.fill, "#ffffff");
});
