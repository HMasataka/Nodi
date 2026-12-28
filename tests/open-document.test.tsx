import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { beforeEach, test, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";

import { createNodiRequest } from "../scripts/nodi-instances.ts";
import { FILE_METHODS } from "../src/agent/contracts.ts";
import { renderHookOnce } from "./support/renderHook.tsx";
import { dispatchFileRequest, dispatchSessionRequest } from "../src/agent/sessionBridge.ts";
import { type EditorSession, useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";
import { failure, success } from "./support/factories.ts";
import { instanceInfo, startInstanceServer } from "./support/instanceServer.ts";

const disk = vi.hoisted(() => ({ files: new Map<string, string>(), beforeRead: () => {} }));

vi.mock("../src/ipc/documentFiles.ts", () => ({
  documentFiles: {
    readAt: async (path: string) => { disk.beforeRead(); return disk.files.get(path) ?? Promise.reject(new Error("ファイルがありません")); },
    create: async (path: string, contents: string) => { disk.files.set(path, contents); },
  },
}));

const openEditor = () => renderHookOnce(useEditorDocument);

const names = (editor: EditorSession) => editor.editor.design().children.map((node) => node.name);
const addBox = (editor: EditorSession, name: string) => success(editor.agentApi.add({ type: "rectangle", name, x: 0, y: 0, width: 10, height: 10 }));

beforeEach(() => { disk.files.clear(); disk.beforeRead = () => {}; });

test("保存した文書から新しい文書へ切り替え、前の文書を開き直せる", async () => {
  const editor = openEditor();
  addBox(editor, "案1");
  success(await editor.files.saveFromAgent("/designs/one.nodi"));
  success(editor.files.createFromAgent());
  assert.deepEqual(names(editor), []);
  assert.equal(editor.editor.sessionInfo().filePath, null);
  assert.match(failure(await editor.files.saveFromAgent()).message, /保存先がありません/);
  success(await editor.files.openFromAgent("/designs/one.nodi"));
  assert.deepEqual(names(editor), ["案1"]);
  assert.equal(editor.editor.sessionInfo().filePath, "/designs/one.nodi");
  assert.equal(success(editor.agentApi.listRevisions()).revisions.length, 1);
});

test("未保存の変更があれば、新規作成も開くこともせず、編集を残す", async () => {
  disk.files.set("/designs/other.nodi", '{"version":1,"children":[]}');
  const editor = openEditor();
  addBox(editor, "未保存");
  const session = editor.editor.sessionInfo();
  assert.match(failure(editor.files.createFromAgent()).message, /未保存/);
  assert.match(failure(await editor.files.openFromAgent("/designs/other.nodi")).message, /未保存/);
  assert.deepEqual(names(editor), ["未保存"]);
  assert.deepEqual(editor.editor.sessionInfo(), session);
});

test("読み込めないファイルと、読み込み中に編集された場合は、今の文書を変えない", async () => {
  disk.files.set("/designs/broken.nodi", '{"version":2,"children":[]}');
  disk.files.set("/designs/ok.nodi", '{"version":1,"children":[]}');
  const editor = openEditor();
  const session = editor.editor.sessionInfo();
  assert.match(failure(await editor.files.openFromAgent("/designs/missing.nodi")).message, /ファイルがありません/);
  assert.match(failure(await editor.files.openFromAgent("/designs/broken.nodi")).message, /version/);
  disk.beforeRead = () => { addBox(editor, "途中の編集"); };
  assert.match(failure(await editor.files.openFromAgent("/designs/ok.nodi")).message, /未保存/);
  assert.deepEqual(names(editor), ["途中の編集"]);
  assert.deepEqual(editor.editor.sessionInfo(), session);
});

test("自分で切り替えた文書は選び直さずに操作でき、ほかの接続は選び直しになる", async () => {
  const editor = openEditor();
  const directory = await mkdtemp(join(tmpdir(), "nodi-open-"));
  const files = { save: editor.files.saveFromAgent, create: editor.files.createFromAgent, open: editor.files.openFromAgent };
  const server = await startInstanceServer(directory, (payload) => {
    if (payload.method === "get_instance_info") return instanceInfo(editor.editor.sessionInfo(), payload.instanceId);
    const method = FILE_METHODS.find((item) => item === payload.method);
    return method
      ? dispatchFileRequest(() => editor.editor.sessionInfo(), { ...payload, method }, files)
      : dispatchSessionRequest(editor.agentApi, editor.editor.sessionInfo(), payload);
  });
  try {
    const [mine, other] = [createNodiRequest(directory), createNodiRequest(directory)];
    const selection = { instanceId: server.instanceId, documentSessionId: editor.editor.sessionInfo().documentSessionId };
    await mine("select_instance", selection);
    await other("select_instance", selection);
    const box = { type: "rectangle", name: "案", x: 0, y: 0, width: 10, height: 10 };
    assert.equal((await mine("add_element", box)).ok, true);
    assert.equal((await mine("new_document")).ok, false);
    assert.equal((await mine("save_document", { path: "/designs/one.nodi" })).ok, true);
    const created = await mine("new_document");
    assert.equal((created.data as { documentSessionId: string }).documentSessionId, editor.editor.sessionInfo().documentSessionId);
    assert.equal((await mine("get_state")).ok, true);
    assert.equal((await mine("open_document", { path: "/designs/one.nodi" })).ok, true);
    assert.equal((await mine("add_element", box)).ok, true);
    assert.deepEqual(names(editor), ["案", "案"]);
    assert.equal((await other("get_state")).code, "document_changed");
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
