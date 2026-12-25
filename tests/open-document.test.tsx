import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { tmpdir } from "node:os";
import { beforeEach, test, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";

import { createNodiRequest } from "../scripts/nodi-instances.ts";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";
import { dispatchFileRequest, dispatchSessionRequest } from "../src/agent/sessionBridge.ts";
import { failure, success } from "./support/factories.ts";

const disk = vi.hoisted(() => ({ files: new Map<string, string>(), beforeRead: () => {} }));

vi.mock("../src/ipc/documentFiles.ts", () => ({
  documentFiles: {
    readAt: async (path: string) => { disk.beforeRead(); return disk.files.get(path) ?? Promise.reject(new Error("ファイルがありません")); },
    create: async (path: string, contents: string) => { disk.files.set(path, contents); },
  },
}));

type Editor = ReturnType<typeof useEditorDocument>;

function openEditor(): Editor {
  let editor!: Editor;
  function Harness() { editor = useEditorDocument(); return null; }
  renderToStaticMarkup(<Harness />);
  return editor;
}

const names = (editor: Editor) => editor.designRef.current.children.map((node) => node.name);
const addBox = (editor: Editor, name: string) => success(editor.agentApi.add({ type: "rectangle", name, x: 0, y: 0, width: 10, height: 10 }));

beforeEach(() => { disk.files.clear(); disk.beforeRead = () => {}; });

test("保存した文書から新しい文書へ切り替え、前の文書を開き直せる", async () => {
  const editor = openEditor();
  addBox(editor, "案1");
  success(await editor.saveFromAgent("/designs/one.nodi"));
  success(editor.createFromAgent());
  assert.deepEqual(names(editor), []);
  assert.equal(editor.mcpSession.info().filePath, null);
  assert.match(failure(await editor.saveFromAgent()).message, /保存先がありません/);
  success(await editor.openFromAgent("/designs/one.nodi"));
  assert.deepEqual(names(editor), ["案1"]);
  assert.equal(editor.mcpSession.info().filePath, "/designs/one.nodi");
  assert.equal(success(editor.agentApi.listRevisions()).revisions.length, 1);
});

test("未保存の変更があれば、新規作成も開くこともせず、編集を残す", async () => {
  disk.files.set("/designs/other.nodi", '{"version":1,"children":[]}');
  const editor = openEditor();
  addBox(editor, "未保存");
  const session = editor.mcpSession.info();
  assert.match(failure(editor.createFromAgent()).message, /未保存/);
  assert.match(failure(await editor.openFromAgent("/designs/other.nodi")).message, /未保存/);
  assert.deepEqual(names(editor), ["未保存"]);
  assert.deepEqual(editor.mcpSession.info(), session);
});

test("読み込めないファイルと、読み込み中に編集された場合は、今の文書を変えない", async () => {
  disk.files.set("/designs/broken.nodi", '{"version":2,"children":[]}');
  disk.files.set("/designs/ok.nodi", '{"version":1,"children":[]}');
  const editor = openEditor();
  const session = editor.mcpSession.info();
  assert.match(failure(await editor.openFromAgent("/designs/missing.nodi")).message, /ファイルがありません/);
  assert.match(failure(await editor.openFromAgent("/designs/broken.nodi")).message, /version/);
  disk.beforeRead = () => { addBox(editor, "途中の編集"); };
  assert.match(failure(await editor.openFromAgent("/designs/ok.nodi")).message, /未保存/);
  assert.deepEqual(names(editor), ["途中の編集"]);
  assert.deepEqual(editor.mcpSession.info(), session);
});

test("自分で切り替えた文書は選び直さずに操作でき、ほかの接続は選び直しになる", async () => {
  const editor = openEditor();
  const instanceId = randomUUID();
  const http = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString());
    const session = () => editor.mcpSession.info();
    const files = { save: editor.saveFromAgent, create: editor.createFromAgent, open: editor.openFromAgent };
    const result = /_document$/.test(payload.method) ? await dispatchFileRequest(session, payload, files) : dispatchSessionRequest(editor.agentApi, session(), payload);
    if (payload.method === "get_instance_info" && result.ok) result.data = { ...result.data as object, instanceId, pid: process.pid };
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(result));
  });
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
  const directory = await mkdtemp(join(tmpdir(), "nodi-open-"));
  await writeFile(join(directory, `${instanceId}.json`), JSON.stringify({ instanceId, pid: process.pid, port: (http.address() as { port: number }).port, token: "token" }));
  try {
    const [mine, other] = [createNodiRequest(directory), createNodiRequest(directory)];
    const selection = { instanceId, documentSessionId: editor.mcpSession.info().documentSessionId };
    await mine("select_instance", selection);
    await other("select_instance", selection);
    const box = { type: "rectangle", name: "案", x: 0, y: 0, width: 10, height: 10 };
    assert.equal((await mine("add_element", box)).ok, true);
    assert.equal((await mine("new_document")).ok, false);
    assert.equal((await mine("save_document", { path: "/designs/one.nodi" })).ok, true);
    const created = await mine("new_document");
    assert.equal((created.data as { documentSessionId: string }).documentSessionId, editor.mcpSession.info().documentSessionId);
    assert.equal((await mine("get_state")).ok, true);
    assert.equal((await mine("open_document", { path: "/designs/one.nodi" })).ok, true);
    assert.equal((await mine("add_element", box)).ok, true);
    assert.deepEqual(names(editor), ["案", "案"]);
    assert.equal((await other("get_state")).code, "document_changed");
  } finally {
    await new Promise((done) => http.close(done));
    await rm(directory, { recursive: true, force: true });
  }
});
