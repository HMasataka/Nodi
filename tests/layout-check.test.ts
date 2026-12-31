import assert from "node:assert/strict";
import { test } from "vitest";

import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import type { LayoutCheck } from "../src/document/layoutCheck.ts";
import type { LayoutMeasure } from "../src/document/layout.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { component, document, frame, instance, rectangle, text } from "./support/factories.ts";
import type { Document, DocumentNode } from "../src/document/types.ts";

// 1文字 10px・1行 20px で折り返す。余白 2px は上下左右に入る。
const measure: LayoutMeasure = (node, wrapWidth = Infinity) => {
  if (node.type !== "text") return { width: node.width, height: node.height };
  const perLine = Math.max(1, Math.floor((wrapWidth - 4) / 10));
  return { width: Math.min(node.content.length, perLine) * 10 + 4, height: Math.ceil(node.content.length / perLine) * 20 + 4 };
};

function check(doc: Document, args: { ignoreIds?: string[]; frameId?: string } = {}) {
  const editor = agentEditor(doc, { measure });
  const { history } = editor;
  const result = responseData<LayoutCheck>(dispatchAgentRequest(editor.api, "check_layout", { frameId: "page", ...args }));
  assert.equal(editor.history, history);
  return result;
}
const page = (...children: DocumentNode[]) => document(frame({ id: "page", width: 200, height: 200, children }));
const nothing: LayoutCheck = { clippedTexts: [], overflows: [], overlappingTexts: [] };

test("枠に収まらない文字を、切れた量とともに出す。余白までは切れたと数えない", () => {
  const result = check(page(
    text({ id: "tall", name: "本文", content: "あいうえおか", width: 34, height: 24 }),
    text({ id: "narrow", name: "札", x: 50, content: "あ", width: 8, height: 24 }),
    text({ id: "tight", x: 100, content: "あ", width: 14, height: 22 }),
    text({ id: "hidden", content: "あいうえおか", width: 34, height: 24, visible: false }),
  ));
  assert.deepEqual(result, { ...nothing, clippedTexts: [{ id: "tall", name: "本文", hiddenWidth: 0, hiddenHeight: 18 }, { id: "narrow", name: "札", hiddenWidth: 4, hiddenHeight: 0 }] });
});

test("親のフレームからのはみ出しを辺ごとに出す。テキストは文字のある範囲で、マスクの中は切り抜いた後の範囲で調べる", () => {
  const result = check(page(
    rectangle({ id: "wide", name: "帯", x: -10, y: 190, width: 230, height: 20 }),
    text({ id: "loose", x: 150, content: "あ", width: 100, height: 24 }),
    frame({ id: "card", x: 20, y: 20, width: 50, height: 50, children: [rectangle({ id: "badge", name: "札", x: 40, y: -5, width: 20, height: 10 })] }),
    rectangle({ id: "mask", isMask: true, width: 100, height: 100 }), rectangle({ id: "photo", width: 500, height: 500 }),
  ));
  assert.deepEqual(result, { ...nothing, overflows: [
    { id: "wide", name: "帯", parentId: "page", overflow: { top: 0, right: 20, bottom: 10, left: 10 } },
    { id: "badge", name: "札", parentId: "card", overflow: { top: 5, right: 10, bottom: 0, left: 0 } },
  ] });
});

test("文字のある範囲が重なったテキストの組を出す。ignoreIds の要素の内と外の重なりだけを外す", () => {
  const doc = page(
    text({ id: "title", name: "見出し", y: 10, content: "あいう", width: 200, height: 24 }),
    text({ id: "side", name: "右の札", x: 100, y: 10, content: "あ", width: 50, height: 24 }),
    frame({ id: "dialog", width: 200, height: 200, children: [
      text({ id: "message", name: "案内", x: 10, y: 20, content: "あいう", width: 100, height: 24 }),
      text({ id: "note", name: "補足", x: 20, y: 20, content: "あ", width: 50, height: 24 }),
    ] }),
  );
  const pairs = (result: LayoutCheck) => result.overlappingTexts.map(({ first, second, width, height }) => [first.id, second.id, width, height]);
  assert.deepEqual(pairs(check(doc)), [["title", "message", 20, 10], ["title", "note", 10, 10], ["message", "note", 10, 20]]);
  assert.deepEqual(pairs(check(doc, { ignoreIds: ["dialog"] })), [["message", "note", 10, 20]]);
  assert.deepEqual(pairs(check(doc, { ignoreIds: ["dialog", "note"] })), []);
});

test("インスタンスの中は上書きに使える ID で、slot に入れた要素はその要素の ID で出す", () => {
  const long = (id: string) => text({ id, name: id, content: "あいうえおか", width: 34, height: 24 });
  const doc: Document = { ...page(instance({ id: "card", componentRef: "card-definition", width: 100, height: 100, slots: { slot: [long("slotted")] } })),
    components: [component({ id: "card-definition", node: frame({ id: "card-root", width: 100, height: 100, children: [frame({ id: "slot", slot: true, y: 50, width: 50, height: 50 }), instance({ id: "inner", componentRef: "label-definition", x: 50, width: 50, height: 50 })] }) }),
      component({ id: "label-definition", node: frame({ id: "label-root", width: 50, height: 50, children: [long("label")] }) })] };
  assert.deepEqual(check(doc).clippedTexts.map(({ id }) => id), ["slotted", "card/inner/label"]);
  assert.deepEqual(check(doc, { frameId: "card" }).clippedTexts.length, 2);
});

test("ないフレームと、ない要素の ID は断る", () => {
  const editor = agentEditor(page(rectangle({ id: "box" })), { measure });
  for (const args of [{ frameId: "missing" }, { frameId: "box" }, { frameId: "page", ignoreIds: ["missing"] }]) assert.equal(dispatchAgentRequest(editor.api, "check_layout", args).ok, false, JSON.stringify(args));
});
