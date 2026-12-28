import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";

import { renderHook } from "./support/renderHook.tsx";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";

const PATH = "/designs/open.nodi";
const watch = vi.hoisted(() => ({ handlers: new Set<() => void>(), startError: null as string | null, listenError: null as string | null }));

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: async () => null }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("../src/ipc/recoveryFiles.ts", () => ({ recoveryFiles: { read: async () => null, write: async () => {}, clear: async () => {} } }));
vi.mock("../src/ipc/documentWatch.ts", () => ({
  documentWatch: {
    // Tauri のコマンドは、失敗の理由を文字列で返す。
    start: () => watch.startError ? Promise.reject(watch.startError) : Promise.resolve(),
    stop: () => Promise.reject("監視を止められません"),
    onChange: async (handler: () => void) => {
      if (watch.listenError) return Promise.reject(watch.listenError);
      watch.handlers.add(handler);
      return () => { watch.handlers.delete(handler); };
    },
  },
}));
vi.mock("../src/ipc/documentFiles.ts", () => ({
  documentFiles: { pickOpen: async () => PATH, read: async () => '{"version":1,"children":[]}' },
}));

beforeEach(() => { watch.handlers.clear(); watch.startError = null; watch.listenError = null; });

test("ファイルの監視を始められないと、文書は開いたまま、外部の変更を反映できないことと理由を示す", async () => {
  watch.startError = "監視の上限に達しました";
  const editor = await renderHook(useEditorDocument);
  await editor.act(() => editor.current.files.open());
  assert.equal(editor.current.state.filePath, PATH);
  assert.match(editor.current.state.error ?? "", /変更は反映されません.*監視の上限に達しました/);
});

test("変更の通知を購読できないときも、理由を示す", async () => {
  watch.listenError = "購読できません";
  const editor = await renderHook(useEditorDocument);
  assert.match(editor.current.state.error ?? "", /変更は反映されません.*購読できません/);
});

test("StrictMode でも通知の購読は1つだけで、画面を外すと残らない", async () => {
  const editor = await renderHook(useEditorDocument, { strict: true });
  assert.equal(watch.handlers.size, 1);
  await editor.act(() => editor.current.files.open());
  assert.equal(editor.current.state.error, null);
  await editor.unmount();
  assert.equal(watch.handlers.size, 0);
});
