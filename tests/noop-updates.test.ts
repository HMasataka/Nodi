import assert from "node:assert/strict";
import { test } from "vitest";

import { createAgentApi } from "../src/agent/api.ts";
import { addAnimation, findNode, moveNode, removeKeyframe, renameNode, setAnimationTiming, setBorder, setFrameStyle, setIcon, setImageFilters, setImageStyle, setKeyframe, setMask, setNodeGeometry, setNodeStyle, setRotation, setShadows, setTextContent, setTextMarkRange, setTextMarks, setTextStyle } from "../src/document/commands/index.ts";
import { commit, createHistory, isDirty } from "../src/document/history.ts";
import { corners, document, failure, frame, icon, image, nodeOf, paletteColor, rectangle, success, text } from "./support/factories.ts";

test("同じ値の編集は文書参照と履歴・保存状態を変えない", () => {
  const original = document(frame({ children: [rectangle(), text(), image()] }));
  const operations = [
    (doc: typeof original) => moveNode(doc, "rectangle", 0, 0),
    (doc: typeof original) => renameNode(doc, "rectangle", "矩形"),
    (doc: typeof original) => setNodeGeometry(doc, "rectangle", { x: 0, y: 0, width: 100, height: 50 }),
    (doc: typeof original) => setRotation(doc, "rectangle", 360),
    (doc: typeof original) => setMask(doc, "rectangle", false),
    (doc: typeof original) => setNodeStyle(doc, "rectangle", { fill: "#f3d9c8", cornerRadii: corners(2), stroke: { color: "#d9bbaa", width: 1 } }),
    (doc: typeof original) => setFrameStyle(doc, "frame", { clipContent: true, fill: "#ffffff" }),
    (doc: typeof original) => setBorder(doc, "frame", {}),
    (doc: typeof original) => setImageStyle(doc, "image", { fit: "cover", focalPoint: { x: 0.5, y: 0.5 } }),
    (doc: typeof original) => setImageFilters(doc, "image", { brightness: 1 }),
    (doc: typeof original) => setTextContent(doc, "text", "テキスト"),
    (doc: typeof original) => setTextStyle(doc, "text", { fontSize: 16, fontFamily: "default" }),
    (doc: typeof original) => setTextMarks(doc, "text", []),
  ];
  const history = createHistory(original, true);
  for (const [index, operation] of operations.entries()) {
    const updated = success(operation(original));
    assert.equal(updated, original, `operation ${index}`);
    assert.equal(commit(history, updated), history);
    assert.equal(isDirty(history, updated), false);
  }
});

test("入れ子要素の更新では対象への経路だけを複製する", () => {
  const target = rectangle({ id: "target" });
  const neighbor = rectangle({ id: "neighbor" });
  const inner = frame({ id: "inner", children: [target, neighbor] });
  const sibling = frame({ id: "sibling" });
  const original = document(frame({ id: "outer", children: [inner] }), sibling);
  const updated = success(renameNode(original, "target", "変更後"));
  assert.notEqual(updated, original);
  assert.notEqual(updated.children[0], original.children[0]);
  assert.notEqual(findNode(updated, "inner"), inner);
  assert.equal(findNode(updated, "neighbor"), neighbor);
  assert.equal(updated.children[1], sibling);
  assert.equal(nodeOf(nodeOf(original.children[0], "frame").children[0], "frame").children[0].name, "矩形");
});

test("MCP の無変更編集は apply を呼ばず新しいリビジョンを作らない", () => {
  let history = createHistory(document(rectangle()), true);
  let applications = 0;
  const api = createAgentApi({ getDocument: () => history.present, getHistory: () => history, getSelectedId: () => null,
    apply: (next) => { applications++; history = commit(history, next); } });
  success(api.setRotation("rectangle", 0));
  success(api.setShapeStyle("rectangle", { fill: "#f3d9c8" }));
  assert.equal(applications, 0);
  assert.equal(history.past.length, 0);
  assert.equal(isDirty(history), false);
  success(api.setRotation("rectangle", 30));
  assert.equal(applications, 1);
  assert.equal(history.past.length, 1);
});

test("アニメーションの値が変わらない編集は文書参照と履歴を変えない", () => {
  const added = success(addAnimation(document(rectangle()), "rectangle", { name: "動き", trigger: "load" }));
  const { document: original, animation: { id } } = added;
  const history = createHistory(original, true);
  for (const updated of [
    success(setAnimationTiming(original, "rectangle", id, { name: "動き", trigger: "load", duration: 1000, delay: 0, repeat: 1 })),
    success(setKeyframe(original, "rectangle", id, "opacity", 1000, { time: 1000, value: 1, easing: "linear" })),
  ]) assert.equal(commit(history, updated), history);
});

test("存在しないキーフレームの変更と削除は失敗する", () => {
  const { document: original, animation: { id } } = success(addAnimation(document(rectangle()), "rectangle", { name: "動き", trigger: "load" }));
  assert.equal(failure(setKeyframe(original, "rectangle", id, "opacity", 500, { value: 0 })).message, "キーフレームが見つかりません: opacity 500ms");
  assert.equal(failure(setKeyframe(original, "rectangle", id, "x", 0, { value: 0 })).message, "キーフレームが見つかりません: x 0ms");
  assert.equal(failure(removeKeyframe(original, "rectangle", id, "opacity", 500)).message, "キーフレームが見つかりません: opacity 500ms");
});

test("キーの順番だけが違う同じ値や、同じ文字範囲への同じ装飾では文書を変えない", () => {
  const color = { type: "palette" as const, id: "pc1" };
  const reordered = { id: "pc1", type: "palette" as const };
  const shadow = { kind: "outer" as const, color, offsetX: 0, offsetY: 1, blur: 2, spread: 0 };
  const original = { ...document(icon({ style: { color } }), rectangle({ shadows: [shadow] }), text({ marks: [{ start: 0, end: 4, color }] })), palette: [paletteColor()] };
  assert.equal(success(setIcon(original, "icon", { color: reordered })), original);
  assert.equal(success(setShadows(original, "rectangle", [{ ...shadow, color: reordered }])), original);
  assert.equal(success(setTextMarkRange(original, "text", { content: "テキスト", start: 0, end: 2, patch: { color: reordered } })), original);
});
