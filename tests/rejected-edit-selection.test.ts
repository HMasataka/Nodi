import assert from "node:assert/strict";
import { test } from "vitest";

import { renderHook } from "./support/renderHook.tsx";
import { useEditor } from "./support/editorDocument.ts";
import { useEditorActions } from "../src/pages/editor/hooks/useEditorActions.ts";
import { component, document, frame, instance, rectangle } from "./support/factories.ts";

/** 矩形とインスタンスのある文書で `selectedIds` を選び、ドラッグを始めた状態の編集画面。 */
async function draggingEditor(...selectedIds: string[]) {
  const editor = await renderHook(useEditor);
  await editor.act(() => {
    editor.current.session.editor.recordDocument({ ...document(rectangle(), instance()), components: [component({ node: frame({ id: "root" }) })] });
    editor.current.session.editor.setSelectedIds(selectedIds);
  });
  await editor.act(() => editor.current.session.editor.beginPreview());
  return editor;
}

type Actions = ReturnType<typeof useEditorActions>;
for (const [label, ids, run] of [
  ["削除", ["rectangle"], (actions) => actions.edit.deleteSelected()],
  ["複数の削除", ["rectangle", "instance"], (actions) => actions.edit.deleteSelected()],
  ["複製", ["rectangle"], (actions) => actions.edit.duplicateSelected()],
  ["インスタンスの配置", ["rectangle"], (actions) => actions.components.onPlaceInstance("cp1")],
  ["インスタンスの切り離し", ["instance"], (actions) => actions.components.onDetach()],
] satisfies [string, string[], (actions: Actions) => unknown][]) {
  test(`ドラッグ中の${label}は拒否され、選択を変えずに理由を示す`, async () => {
    const editor = await draggingEditor(...ids);
    const before = editor.current.session.state.design;
    await editor.act(() => run(editor.current.actions));
    assert.equal(editor.current.session.state.design, before);
    assert.deepEqual(editor.current.session.state.selectedIds, ids);
    assert.match(editor.current.session.state.error ?? "", /ドラッグ中/);
  });
}

test("ドラッグ中に足せなかったアニメーションは、開く対象として返さない", async () => {
  const editor = await draggingEditor("rectangle");
  await editor.act(() => assert.equal(editor.current.actions.timeline.onAddAnimation(), null));
  assert.match(editor.current.session.state.error ?? "", /ドラッグ中/);
});

test("ドラッグしていなければ、削除で選択が外れ、複製で複製した要素が選ばれる", async () => {
  const editor = await draggingEditor("rectangle");
  await editor.act(() => editor.current.session.editor.finishPreview(false));
  await editor.act(() => editor.current.actions.edit.duplicateSelected());
  const copied = editor.current.session.state.selected;
  assert.ok(copied && copied.id !== "rectangle");
  await editor.act(() => editor.current.actions.edit.deleteSelected());
  assert.deepEqual(editor.current.session.state.selectedIds, []);
  assert.deepEqual(editor.current.session.state.design.children.map((node) => node.id), ["rectangle", "instance"]);
});
