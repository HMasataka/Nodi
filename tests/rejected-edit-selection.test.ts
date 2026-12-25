import assert from "node:assert/strict";
import { test } from "vitest";

import { renderHook } from "./support/renderHook.tsx";
import { useEditorActions } from "../src/pages/editor/hooks/useEditorActions.ts";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";
import { component, document, frame, instance, rectangle } from "./support/factories.ts";

/** 矩形とインスタンスのある文書で `selectedIds` を選び、ドラッグを始めた状態の編集画面。 */
async function draggingEditor(...selectedIds: string[]) {
  const editor = await renderHook(() => {
    const session = useEditorDocument();
    return { session, actions: useEditorActions(session, { playhead: 0, scrollProgress: 0 }) };
  });
  await editor.act(() => {
    editor.current.session.recordDocument({ ...document(rectangle(), instance()), components: [component({ node: frame({ id: "root" }) })] });
    editor.current.session.setSelectedIds(selectedIds);
  });
  await editor.act(() => editor.current.session.beginPreview());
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
    const before = editor.current.session.design;
    await editor.act(() => run(editor.current.actions));
    assert.equal(editor.current.session.design, before);
    assert.deepEqual(editor.current.session.selectedIds, ids);
    assert.match(editor.current.session.error ?? "", /ドラッグ中/);
  });
}

test("ドラッグ中に足せなかったアニメーションは、開く対象として返さない", async () => {
  const editor = await draggingEditor("rectangle");
  await editor.act(() => assert.equal(editor.current.actions.timeline.onAddAnimation(), null));
  assert.match(editor.current.session.error ?? "", /ドラッグ中/);
});

test("ドラッグしていなければ、削除で選択が外れ、複製で複製した要素が選ばれる", async () => {
  const editor = await draggingEditor("rectangle");
  await editor.act(() => editor.current.session.finishPreview(false));
  await editor.act(() => editor.current.actions.edit.duplicateSelected());
  const copied = editor.current.session.selected;
  assert.ok(copied && copied.id !== "rectangle");
  await editor.act(() => editor.current.actions.edit.deleteSelected());
  assert.deepEqual(editor.current.session.selectedIds, []);
  assert.deepEqual(editor.current.session.design.children.map((node) => node.id), ["rectangle", "instance"]);
});
