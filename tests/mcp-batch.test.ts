import assert from "node:assert/strict";
import { test } from "vitest";

import { createAgentApi } from "../src/agent/api.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import type { Document } from "../src/document/types.ts";
import { commit, createHistory, undo } from "../src/document/history.ts";
import { document, frame, rectangle } from "./support/factories.ts";

function editor(initial: Document) {
  let history = createHistory(initial);
  const api = createAgentApi({ getDocument: () => history.present, getHistory: () => history, getSelectedId: () => null, apply: (next) => { history = commit(history, next); } });
  return { api, history: () => history };
}

test("まとめて実行は前の結果の ID を参照でき、全部を一度に反映して Undo の1回で戻る", () => {
  const { api, history } = editor(document(frame({ id: "screen", width: 400, height: 300 })));
  const response = dispatchAgentRequest(api, "batch", { operations: [
    { method: "add_element", args: { type: "frame", name: "カード", parentId: "screen", x: 10, y: 10, width: 200, height: 120 } },
    { method: "add_element", args: { type: "text", name: "見出し", content: "Hello", parentId: "$0", x: 16, y: 16, width: 120, height: 24 } },
    { method: "set_frame_layout", args: { id: "$0", layoutMode: "vertical", padding: 16 } },
    { method: "rename_element", args: { id: "$1", name: "$$1 の見出し" } },
    { method: "move_element", args: { id: "$0", x: "$0.width", y: 20 } },
  ] });
  assert.equal(response.ok, true);
  if (!response.ok) return;
  const { results, changed } = response.data as { results: { id: string; name: string; parentId: string; x: number; resolved?: unknown }[]; changed: boolean };
  assert.equal(changed, true);
  assert.equal(results.length, 5);
  assert.equal(results[1].parentId, results[0].id);
  assert.equal(results[3].name, "$1 の見出し");
  assert.equal(results[4].x, 200);
  assert.equal("resolved" in results[2], false, "途中の結果に解決後の位置は入れない");
  assert.equal(history().past.length, 1, "反映は1回");
  assert.deepEqual(undo(history()).present, document(frame({ id: "screen", width: 400, height: 300 })));
});

test("途中で失敗したら何も反映せず、何番目のどの操作で失敗したかを返す", () => {
  const initial = document(rectangle({ id: "box" }));
  const { api, history } = editor(initial);
  const failed = dispatchAgentRequest(api, "batch", { operations: [
    { method: "rename_element", args: { id: "box", name: "変えた" } },
    { method: "move_element", args: { id: "missing", x: 0, y: 0 } },
  ] });
  assert.equal(failed.ok, false);
  assert.match(failed.ok ? "" : failed.error, /^1 番目の操作（move_element）で失敗しました: 要素が見つかりません: missing/);
  assert.equal(history().present, initial);
  assert.equal(history().past.length, 0);

  for (const [operations, message] of [
    [[{ method: "rename_element", args: { id: "$1", name: "x" } }], /まだ実行していない操作/],
    [[{ method: "get_element", args: { id: "box" } }, { method: "rename_element", args: { id: "$0.missing", name: "x" } }], /missing がありません/],
    [[{ method: "select_element", args: { id: "box" } }], /まとめて実行できません/],
    [[{ method: "capture_canvas", args: {} }], /まとめて実行できません/],
    [[{ method: "batch", args: { operations: [] } }], /まとめて実行できません/],
    [[{ method: "unknown_method" }], /未知の操作です/],
  ] as const) {
    const response = dispatchAgentRequest(api, "batch", { operations });
    assert.equal(response.ok, false);
    assert.match(response.ok ? "" : response.error, message);
  }
  assert.equal(dispatchAgentRequest(api, "batch", { operations: [] }).ok, false);
  assert.equal(history().past.length, 0);
});

test("読み取りだけのまとめて実行は文書を変えず、編集できない状態なら反映しない", () => {
  const initial = document(rectangle({ id: "box" }));
  const { api, history } = editor(initial);
  const read = dispatchAgentRequest(api, "batch", { operations: [{ method: "get_element", args: { id: "box" } }, { method: "list_palette" }] });
  assert.equal(read.ok && (read.data as { changed: boolean }).changed, false);
  assert.equal(history().past.length, 0);

  const locked = createAgentApi({ getDocument: () => initial, getHistory: () => createHistory(initial), getSelectedId: () => null,
    apply: () => assert.fail("反映しない"), canEdit: () => ({ type: "Failure", error: new Error("保存中は編集できません") }) });
  const response = dispatchAgentRequest(locked, "batch", { operations: [{ method: "rename_element", args: { id: "box", name: "x" } }] });
  assert.equal(response.ok, false);
  assert.match(response.ok ? "" : response.error, /保存中/);
});
