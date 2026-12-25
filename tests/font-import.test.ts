import assert from "node:assert/strict";
import { test } from "vitest";

import { renderHook } from "./support/renderHook.tsx";
import { success } from "./support/factories.ts";
import { testFontBytes } from "./support/fontFile.ts";
import { useEditorActions } from "../src/pages/editor/hooks/useEditorActions.ts";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";

function openEditor() {
  return renderHook(() => {
    const session = useEditorDocument();
    return { session, actions: useEditorActions(session, { playhead: 0, scrollProgress: 0 }) };
  });
}

/** 読み込みが終わる時を、テストから決められるファイル。 */
function pendingFile(name: string, bytes: Uint8Array) {
  let finish = () => {};
  const loaded = new Promise<ArrayBuffer>((resolve) => { finish = () => resolve(bytes.slice().buffer as ArrayBuffer); });
  return { file: { name, arrayBuffer: () => loaded } as unknown as File, finish: () => finish() };
}

type Editor = Awaited<ReturnType<typeof openEditor>>;
const addBox = (editor: Editor) => editor.act(() => success(editor.current.session.agentApi.add({ type: "rectangle", name: "途中の編集", x: 0, y: 0, width: 10, height: 10 })));
const names = (editor: Editor) => editor.current.session.design.children.map((node) => node.name);
const families = (editor: Editor) => (editor.current.session.design.fonts ?? []).map((font) => font.family);

test("フォントの読み込み中に編集しても、その編集とフォントの両方が残る", async () => {
  const editor = await openEditor();
  const { file, finish } = pendingFile("demo.ttf", testFontBytes({ family: "Demo" }));
  await editor.act(() => editor.current.actions.fonts.onImport([file]));
  await addBox(editor);
  await editor.act(finish);
  assert.deepEqual(names(editor), ["途中の編集"]);
  assert.deepEqual(families(editor), ["Demo"]);
});

test("取り込めないフォントは理由を示し、読み込み中の編集を残す", async () => {
  const editor = await openEditor();
  const { file, finish } = pendingFile("broken.ttf", new Uint8Array(4));
  await editor.act(() => editor.current.actions.fonts.onImport([file]));
  await addBox(editor);
  await editor.act(finish);
  assert.deepEqual(names(editor), ["途中の編集"]);
  assert.match(editor.current.session.error ?? "", /^broken\.ttf: /);
});

test("フォントの読み込み中に文書が切り替わったら、新しい文書を変えずに中止を知らせる", async () => {
  const editor = await openEditor();
  const { file, finish } = pendingFile("demo.ttf", testFontBytes({ family: "Demo" }));
  await editor.act(() => editor.current.actions.fonts.onImport([file]));
  await editor.act(() => success(editor.current.session.createFromAgent()));
  await editor.act(finish);
  assert.deepEqual(families(editor), []);
  assert.match(editor.current.session.error ?? "", /文書が切り替わった/);
});
