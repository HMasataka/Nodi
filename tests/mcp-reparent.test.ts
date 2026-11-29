import assert from "node:assert/strict";
import { test } from "vitest";

import { createAgentApi } from "../src/agent/api.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { listLocatedNodes } from "../src/document/geometry.ts";
import { reparentNode } from "../src/document/commands/index.ts";
import { transformedCorners } from "../src/document/transform.ts";
import type { Document, FrameNode } from "../src/document/types.ts";
import { commit, createHistory, undo } from "../src/document/history.ts";
import { component, document, frame, instance, rectangle, success, text } from "./support/factories.ts";

// 回転した親の中へ移しても、四隅の位置が変わらないことを確かめる。
function corners(doc: Document, id: string) {
  const entry = listLocatedNodes(doc).find((item) => item.node.id === id)!;
  return transformedCorners(entry.world, entry.node.width, entry.node.height).map(({ x, y }) => [Number(x.toFixed(4)), Number(y.toFixed(4))]);
}

function design(): Document {
  return document(
    frame({ id: "panel", x: 100, y: 100, width: 200, height: 100, rotation: 90, children: [rectangle({ id: "inside", x: 10, y: 10, width: 20, height: 20 })] }),
    rectangle({ id: "box", x: 40, y: 30, width: 60, height: 20, rotation: 15 }),
    frame({ id: "stack", x: 400, y: 0, width: 100, height: 200, layoutMode: "vertical", padding: 10, children: [
      rectangle({ id: "row", x: 0, y: 0, width: 10, height: 30, widthConstraint: { mode: "fill" } }),
    ] }),
  );
}

test("見た目を保って回転した親へ移すと、四隅の位置を保ったまま親基準の座標と回転を直す", () => {
  const before = design();
  const moved = success(reparentNode(before, "box", { parentId: "panel" }));
  const panel = moved.children[0] as FrameNode;
  assert.deepEqual(panel.children.map((child) => child.id), ["inside", "box"], "省略時は最前面");
  assert.deepEqual(corners(moved, "box"), corners(before, "box"));
  assert.equal(panel.children[1].rotation, 285);
  // 親基準の値を保つときは x・y・回転をそのまま使う。
  const local = success(reparentNode(before, "box", { parentId: "panel", index: 0, keep: "local" }));
  const kept = (local.children[0] as FrameNode).children[0];
  assert.deepEqual([kept.id, kept.x, kept.y, kept.rotation], ["box", 40, 30, 15]);
});

test("自動レイアウトの中から出すときは、並びで決まっていた位置と大きさで置く", () => {
  const moved = success(reparentNode(design(), "row", { parentId: null }));
  const row = moved.children.at(-1)!;
  assert.deepEqual([row.id, row.x, row.y, row.width, row.height], ["row", 410, 10, 80, 30]);
  assert.deepEqual((moved.children[2] as FrameNode).children, []);
});

test("同じ親の中なら重なり順だけを変え、変わらないときは文書をそのまま返す", () => {
  const doc = design();
  const back = success(reparentNode(doc, "stack", { parentId: null, index: 0 }));
  assert.deepEqual(back.children.map((child) => child.id), ["stack", "panel", "box"]);
  assert.equal(success(reparentNode(doc, "stack", { parentId: null })), doc);
  assert.equal(success(reparentNode(doc, "box", { parentId: null, index: 1 })), doc);
});

test("slot の中身を外へ出せ、自分や子孫・フレームでない要素・インスタンスの中へは移せない", () => {
  const card = component({ id: "cp_card", name: "カード", node: frame({ id: "card-root", children: [frame({ id: "card-body", slot: true })] }) });
  const doc: Document = { ...document(instance({ id: "use", componentRef: "cp_card", slots: { "card-body": [text({ id: "note" })] } }), frame({ id: "outer", children: [frame({ id: "inner" })] }), rectangle({ id: "box" })), components: [card] };
  const out = success(reparentNode(doc, "note", { parentId: null, keep: "local" }));
  assert.deepEqual(out.children[0].type === "instance" ? out.children[0].slots : undefined, { "card-body": [] });
  assert.equal(out.children.at(-1)?.id, "note");
  for (const [id, parentId, message] of [
    ["outer", "outer", /自分自身や子孫/], ["outer", "inner", /自分自身や子孫/], ["box", "use", /インスタンスの中/],
    ["outer", "box", /フレームの中にだけ/], ["box", "missing", /移す先が見つかりません/], ["missing", null, /要素が見つかりません/],
  ] as const) {
    const result = reparentNode(doc, id, { parentId });
    assert.equal(result.type, "Failure", `${id} → ${parentId}`);
    assert.match((result as { error: Error }).error.message, message);
  }
  assert.equal(reparentNode(doc, "box", { parentId: null, index: -1 }).type, "Failure");
});

test("MCP で親を付け替え・重なり順を変え、Undo の1回で戻る", () => {
  const initial = design();
  let history = createHistory(initial);
  const api = createAgentApi({ getDocument: () => history.present, getHistory: () => history, getSelectedId: () => null, apply: (next) => { history = commit(history, next); } });
  const moved = dispatchAgentRequest(api, "reparent_element", { id: "box", parentId: "panel", index: 0 });
  assert.equal(moved.ok, true);
  assert.equal(moved.ok && (moved.data as { parentId: string }).parentId, "panel");
  assert.deepEqual(undo(history).present, initial);
  assert.equal(dispatchAgentRequest(api, "reparent_element", { id: "panel", parentId: "inside" }).ok, false);
  const reordered = dispatchAgentRequest(api, "reorder_element", { id: "inside", direction: "front" });
  assert.equal(reordered.ok, true);
  assert.deepEqual((history.present.children[0] as FrameNode).children.map((child) => child.id), ["box", "inside"]);
  assert.equal(dispatchAgentRequest(api, "reorder_element", { id: "inside", direction: "up" }).ok, false);
});
