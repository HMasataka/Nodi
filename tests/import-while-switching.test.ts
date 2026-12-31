import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { beforeEach, test, vi } from "vitest";

import { createHistory } from "../src/document/history.ts";
import { renderHook } from "./support/renderHook.tsx";
import { useEditor } from "./support/editorDocument.ts";
import { document, nodeOf, success } from "./support/factories.ts";
import { findNode, setNodeGeometry } from "../src/document/commands/index.ts";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0L24 24" fill="none" stroke="#000000"/></svg>`;
let finishImage = () => {};

beforeEach(() => {
  vi.stubGlobal("DOMParser", DOMParser);
  vi.stubGlobal("FileReader", class { result = "data:image/png;base64,AAAA"; onload = () => {}; readAsDataURL() { finishImage = () => this.onload(); } });
  vi.stubGlobal("Image", class { naturalWidth = 1; naturalHeight = 1; onload = () => {}; set src(_: string) { queueMicrotask(() => this.onload()); } });
});

type Editor = Awaited<ReturnType<typeof openEditor>>;
/** 「枠」を選んだ編集画面。 */
async function openEditor() {
  const editor = await renderHook(useEditor);
  const add = (type: "frame" | "rectangle", name: string) => editor.act(() => {
    editor.current.session.editor.setSelectedId(success(editor.current.session.agentApi.add({ type, name, x: 0, y: 0, width: 100, height: 100 })).id);
  });
  await add("rectangle", "ほか");
  await add("frame", "枠");
  return editor;
}
const design = (editor: Editor) => editor.current.session.state.design;

const IMPORTS = [
  ["画像", async (editor: Editor) => {
    await editor.act(() => { void editor.current.actions.importImage({ name: "取り込み.png", type: "image/png", size: 10 } as File); });
    return () => finishImage();
  }],
  ["SVG", async (editor: Editor) => {
    let finish = () => {};
    const loaded = new Promise<string>((resolve) => { finish = () => resolve(SVG); });
    await editor.act(() => { void editor.current.actions.importSvg({ name: "取り込み.svg", size: 10, text: () => loaded } as unknown as File); });
    return () => finish();
  }],
] as const;

test.each(IMPORTS)("%sの読み込み中に文書が切り替わったら、新しい文書を変えずに中止を知らせる", async (kind, start) => {
  const editor = await openEditor();
  const finish = await start(editor);
  await editor.act(() => editor.current.session.editor.replace(createHistory(document()), null));
  await editor.act(finish);
  assert.deepEqual(design(editor).children, []);
  assert.equal(editor.current.session.state.error, `${kind}の読み込み中に文書が切り替わったため、取り込みを中止しました`);
});

test.each(IMPORTS)("%sは、読み込み中に選択を変えても、始めたときに選んでいたフレームに入れ、その間の編集を残す", async (_kind, start) => {
  const editor = await openEditor();
  const [other, target] = design(editor).children;
  const finish = await start(editor);
  await editor.act(() => { editor.current.session.editor.setSelectedId(other.id); });
  await editor.act(() => { editor.current.session.editor.applyDocument(setNodeGeometry(design(editor), target.id, { x: 50, y: 0, width: 100, height: 100 })); });
  await editor.act(finish);
  const parent = nodeOf(findNode(design(editor), target.id), "frame");
  assert.deepEqual([parent.x, parent.children.map(({ name }) => name)], [50, ["取り込み"]]);
});

test.each(IMPORTS)("%sは、読み込み中に始めたときのフレームが消えたら最上位に置く", async (_kind, start) => {
  const editor = await openEditor();
  const finish = await start(editor);
  await editor.act(() => editor.current.actions.edit.deleteSelected());
  await editor.act(finish);
  assert.deepEqual(design(editor).children.map(({ name }) => name), ["ほか", "取り込み"]);
});
