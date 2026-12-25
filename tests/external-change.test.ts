import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";

import { renderHook } from "./support/renderHook.tsx";
import { serializeDocument } from "../src/persistence/format.ts";
import { useEditorActions } from "../src/pages/editor/hooks/useEditorActions.ts";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";
import { useEditorShortcuts } from "../src/pages/editor/hooks/useEditorShortcuts.ts";
import { document, failure, rectangle, success } from "./support/factories.ts";

const PATH = "/designs/open.nodi";
const disk = vi.hoisted(() => ({ files: new Map<string, string>(), notifyChange: () => {}, afterWrite: () => {}, unreadable: false }));

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: async () => null }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("../src/ipc/recoveryFiles.ts", () => ({ recoveryFiles: { read: async () => null, write: async () => {}, clear: async () => {} } }));
vi.mock("../src/ipc/documentWatch.ts", () => ({
  documentWatch: { start: async () => {}, stop: async () => {}, onChange: async (handler: () => void) => { disk.notifyChange = handler; return () => {}; } },
}));
vi.mock("../src/ipc/documentFiles.ts", () => ({
  documentFiles: {
    pickOpen: async () => PATH,
    read: async (path: string) => (disk.unreadable ? undefined : disk.files.get(path)) ?? Promise.reject(new Error("ファイルがありません")),
    write: async (path: string, contents: string) => { disk.files.set(path, contents); disk.afterWrite(); },
  },
}));

const contentsWith = (name: string) => success(serializeDocument(document(rectangle({ id: name, name }))));
const names = (editor: { current: { session: ReturnType<typeof useEditorDocument> } }) => editor.current.session.design.children.map((node) => node.name);

/** ファイルを開いて編集したあとに外部で書き換わり、確認のダイアログが出ている編集画面。 */
async function confirmingEditor() {
  const keyboard = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  vi.stubGlobal("window", keyboard);
  disk.files.set(PATH, contentsWith("元"));
  const editor = await renderHook(() => {
    const session = useEditorDocument();
    const actions = useEditorActions(session, { playhead: 0, scrollProgress: 0 });
    useEditorShortcuts({ save: () => { void session.saveFile(); }, undo: () => session.stepHistory("undo"), delete: actions.edit.deleteSelected }, session.isDialogOpen);
    return { session };
  });
  await editor.act(() => editor.current.session.openFile());
  await editor.act(() => success(editor.current.session.agentApi.add({ type: "rectangle", name: "未保存", x: 0, y: 0, width: 10, height: 10 })));
  await editor.act(() => editor.current.session.setSelectedIds(["元"]));
  const press = (key: string, ctrlKey = false) => editor.act(() => {
    keyboard.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key, code: key, ctrlKey, metaKey: false, shiftKey: false, altKey: false }));
  });
  const changeOutside = (name: string) => { disk.files.set(PATH, contentsWith(name)); return editor.act(() => disk.notifyChange()); };
  const answer = (value: boolean) => editor.act(() => editor.current.session.confirmation!.resolve(value));
  await changeOutside("外部1");
  assert.ok(editor.current.session.confirmation);
  return { editor, press, changeOutside, answer };
}

beforeEach(() => { disk.files.clear(); disk.afterWrite = () => {}; disk.unreadable = false; vi.stubGlobal("navigator", { platform: "Linux" }); });

test("ダイアログの表示中は保存・削除・元に戻すのショートカットが動かず、閉じると動く", async () => {
  const { editor, press, answer } = await confirmingEditor();
  await press("s", true);
  await press("Delete");
  await press("z", true);
  assert.equal(disk.files.get(PATH), contentsWith("外部1"));
  assert.deepEqual(names(editor), ["元", "未保存"]);
  await answer(false);
  await press("Delete");
  assert.deepEqual(names(editor), ["未保存"]);
  await press("z", true);
  assert.deepEqual(names(editor), ["元", "未保存"]);
  await press("s", true);
  assert.match(disk.files.get(PATH)!, /未保存/);
});

test("外部の変更を確認している間は保存を始めず、再読み込みでディスクと画面が一致する", async () => {
  const { editor, answer } = await confirmingEditor();
  await editor.act(() => editor.current.session.saveFile());
  await answer(true);
  assert.equal(disk.files.get(PATH), contentsWith("外部1"));
  assert.deepEqual(names(editor), ["外部1"]);
  assert.equal(editor.current.session.isDirty, false);
});

test("確認している間にファイルがさらに変わったら、今のディスクの内容を読み込む", async () => {
  const { editor, changeOutside, answer } = await confirmingEditor();
  await changeOutside("外部2");
  await answer(true);
  assert.deepEqual(names(editor), ["外部2"]);
});

test("確認している間に文書が編集されたら、その編集を残す", async () => {
  const { editor, answer } = await confirmingEditor();
  await editor.act(() => success(editor.current.session.agentApi.add({ type: "rectangle", name: "確認中の編集", x: 0, y: 0, width: 10, height: 10 })));
  await answer(true);
  assert.deepEqual(names(editor), ["元", "未保存", "確認中の編集"]);
  assert.match(editor.current.session.error ?? "", /現在のドキュメントを維持しました/);
});

async function openedEditor() {
  disk.files.set(PATH, contentsWith("元"));
  const editor = await renderHook(useEditorDocument);
  await editor.act(() => editor.current.openFile());
  const add = (name: string) => editor.act(() => success(editor.current.agentApi.add({ type: "rectangle", name, x: 0, y: 0, width: 10, height: 10 })));
  return { editor, add };
}

test("画面から保存した直後に外部で書き換えられたら、その変更に気づき、MCP からの保存で上書きしない", async () => {
  const { editor, add } = await openedEditor();
  await add("編集1");
  const outside = contentsWith("外部");
  disk.afterWrite = () => { disk.afterWrite = () => {}; disk.files.set(PATH, outside); };
  await editor.act(() => editor.current.saveFile());
  await add("編集2");
  await editor.act(async () => { assert.match(failure(await editor.current.saveFromAgent()).message, /ほかで変更/); });
  assert.equal(disk.files.get(PATH), outside);
  await editor.act(() => disk.notifyChange());
  assert.ok(editor.current.confirmation);
});

test("画面から保存した直後にファイルを読めなくても、次の MCP からの保存ができる", async () => {
  const { editor, add } = await openedEditor();
  await add("編集1");
  disk.unreadable = true;
  await editor.act(() => editor.current.saveFile());
  disk.unreadable = false;
  await add("編集2");
  await editor.act(async () => { success(await editor.current.saveFromAgent()); });
  assert.match(disk.files.get(PATH)!, /編集2/);
});

test("外部の変更の読み込み中に始めたドラッグは再読み込みで終わり、そのあとも編集できる", async () => {
  const { editor, add } = await openedEditor();
  disk.files.set(PATH, contentsWith("外部"));
  await editor.act(() => { disk.notifyChange(); editor.current.beginPreview(); });
  await add("編集");
  assert.deepEqual(editor.current.design.children.map((node) => node.name), ["外部", "編集"]);
});
