import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";

import { renderHook } from "./support/renderHook.tsx";
import { useEditor } from "./support/editorDocument.ts";
import { document, failure, rectangle, success } from "./support/factories.ts";

const files = vi.hoisted(() => ({ contents: "", finishWrite: () => {} }));

vi.mock("../src/ipc/documentFiles.ts", () => ({
  documentFiles: {
    pickSave: async () => "/designs/saved.nodi",
    write: (_: string, contents: string) => new Promise<void>((resolve) => { files.contents = contents; files.finishWrite = resolve; }),
  },
}));

beforeEach(() => { files.contents = ""; files.finishWrite = () => {}; });

const box = (name: string) => ({ type: "rectangle" as const, name, x: 0, y: 0, width: 10, height: 10 });

/** 矩形を 1 つ選んだ編集画面。`revisions` は履歴の時点の数。 */
async function openEditor() {
  const view = await renderHook(useEditor);
  await view.act(() => {
    view.current.session.editor.recordDocument(document(rectangle({ id: "a", x: 0 })));
    view.current.session.editor.setSelectedIds(["a"]);
  });
  return { ...view, get session() { return view.current.session; }, get actions() { return view.current.actions; },
    revisions: () => success(view.current.session.agentApi.listRevisions()).revisions.length };
}

test("同じイベントの中で続けた MCP の要求は、描き直しを待たずに直前の編集と選択を読む", async () => {
  const editor = await openEditor();
  await editor.act(() => {
    const { agentApi, editor: store } = editor.session;
    const { id } = success(agentApi.add(box("足した")));
    store.setSelectedId(id);
    success(agentApi.rename(id, "変えた"));
    const state = success(agentApi.getState());
    assert.equal(state.selected?.name, "変えた");
    assert.equal(state.document.children.length, 2);
    assert.deepEqual(editor.session.state.selectedIds, ["a"], "描画した値は、イベントが終わるまで変わらない");
  });
  assert.equal(editor.session.state.selected?.name, "変えた");
});

test("同じイベントの中で続けた編集は、前の編集を消さずに履歴を 1 件ずつ残す", async () => {
  const editor = await openEditor();
  const before = editor.revisions();
  await editor.act(() => { for (let i = 0; i < 3; i += 1) editor.actions.edit.nudgeSelected(1, 0); });
  assert.equal(editor.session.state.design.children[0].x, 3);
  assert.equal(editor.revisions(), before + 3);
});

test("掴んで動かして離すまでが 1 つのイベントでも、履歴は 1 件で、離すと次の編集を受け付ける", async () => {
  const editor = await openEditor();
  const before = editor.revisions();
  await editor.act(() => {
    const { editor: store, agentApi } = editor.session;
    store.beginPreview();
    for (const x of [5, 9]) store.previewDocument({ ...store.design(), children: [rectangle({ id: "a", x })] });
    assert.match(failure(agentApi.rename("a", "拒否")).message, /ドラッグ中/);
    store.finishPreview(true);
    success(agentApi.rename("a", "受け付ける"));
  });
  assert.equal(editor.revisions(), before + 2);
  assert.deepEqual([editor.session.state.design.children[0].x, editor.session.state.design.children[0].name], [9, "受け付ける"]);
});

test("保存を待つ間の編集は、未保存のまま残る", async () => {
  const editor = await openEditor();
  let saving = Promise.resolve();
  await editor.act(() => { saving = editor.session.files.save(); });
  assert.equal(editor.session.state.isBusy, true);
  await editor.act(() => success(editor.session.agentApi.add(box("保存中の編集"))));
  await editor.act(() => { files.finishWrite(); return saving; });
  assert.equal(editor.session.state.isBusy, false);
  assert.equal(editor.session.state.filePath, "/designs/saved.nodi");
  assert.equal(editor.session.state.isDirty, true);
  assert.doesNotMatch(files.contents, /保存中の編集/);
  await editor.act(() => editor.session.editor.stepHistory("undo"));
  assert.equal(editor.session.state.isDirty, false, "保存した時点まで戻すと、未保存でなくなる");
});

test("保存を待つ間に始めたドラッグは、保存が終わっても続く", async () => {
  const editor = await openEditor();
  let saving = Promise.resolve();
  await editor.act(() => { saving = editor.session.files.save(); });
  await editor.act(() => { editor.session.editor.beginPreview(); editor.session.editor.previewDocument(document(rectangle({ id: "a", x: 40 }))); });
  await editor.act(() => { files.finishWrite(); return saving; });
  assert.equal(editor.session.state.design.children[0].x, 40);
  assert.equal(editor.session.state.isDirty, true);
  await editor.act(() => editor.session.editor.finishPreview(false));
  assert.equal(editor.session.state.design.children[0].x, 0);
  assert.equal(editor.session.state.isDirty, false);
});
