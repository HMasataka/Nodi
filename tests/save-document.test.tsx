import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Result } from "@praha/byethrow";
import { beforeEach, test, vi } from "vitest";

import { parseDocumentContents } from "../src/persistence/documentFile.ts";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";
import { createDocumentSession, dispatchFileRequest } from "../src/agent/sessionBridge.ts";
import { failure, success } from "./support/factories.ts";

const disk = vi.hoisted(() => ({ files: new Map<string, string>(), openPath: null as string | null }));

vi.mock("../src/ipc/documentFiles.ts", () => ({
  documentFiles: {
    pickOpen: async () => disk.openPath,
    pickSave: () => Promise.reject(new Error("保存先の選択画面を出しました")),
    read: async (path: string) => disk.files.get(path) ?? Promise.reject(new Error("ファイルがありません")),
    write: async (path: string, contents: string) => { disk.files.set(path, contents); },
    create: async (path: string, contents: string) => {
      if (disk.files.has(path)) return Promise.reject(new Error("同じ名前のファイルがあります"));
      disk.files.set(path, contents);
      return undefined;
    },
  },
}));

const EMPTY = '{"version":1,"children":[]}';

function openEditor() {
  let editor!: ReturnType<typeof useEditorDocument>;
  function Harness() { editor = useEditorDocument(); return null; }
  renderToStaticMarkup(<Harness />);
  return editor;
}

const addButton = (editor: ReturnType<typeof useEditorDocument>, name: string) =>
  success(editor.agentApi.add({ type: "rectangle", name, x: 0, y: 0, width: 10, height: 10 }));
const savedNames = (path: string) => success(parseDocumentContents(disk.files.get(path)!)).children.map((node) => node.name);
const savedRevision = (editor: ReturnType<typeof useEditorDocument>) => success(editor.agentApi.listRevisions()).revisions.find((revision) => revision.isSaved)?.id;

beforeEach(() => { disk.files.clear(); disk.openPath = null; });

test("新しいファイルに保存したあとは、path を省いて同じファイルに保存できる", async () => {
  const editor = openEditor();
  addButton(editor, "最初");
  assert.match(failure(await editor.saveFromAgent()).message, /保存先がありません/);
  const first = success(await editor.saveFromAgent("/designs/new.nodi"));
  assert.equal(first.filePath, "/designs/new.nodi");
  assert.equal(first.revisionId, savedRevision(editor));
  addButton(editor, "次");
  const second = success(await editor.saveFromAgent());
  assert.notEqual(second.revisionId, first.revisionId);
  assert.equal(second.revisionId, savedRevision(editor));
  assert.deepEqual(savedNames("/designs/new.nodi"), ["最初", "次"]);
});

test("同じ名前のファイルがあれば上書きせず、未保存のまま残す", async () => {
  disk.files.set("/designs/other.nodi", EMPTY);
  const editor = openEditor();
  const before = savedRevision(editor);
  addButton(editor, "編集");
  assert.match(failure(await editor.saveFromAgent("/designs/other.nodi")).message, /同じ名前/);
  assert.equal(disk.files.get("/designs/other.nodi"), EMPTY);
  assert.equal(savedRevision(editor), before);
  assert.match(failure(await editor.saveFromAgent()).message, /保存先がありません/);
});

test("開いたあとにほかで変更されたファイルは上書きせず、別のファイルには保存できる", async () => {
  disk.files.set("/designs/open.nodi", EMPTY);
  disk.openPath = "/designs/open.nodi";
  const editor = openEditor();
  await editor.openFile();
  addButton(editor, "編集");
  const external = '{"version":1,"children":[],"themes":["light"]}';
  disk.files.set("/designs/open.nodi", external);
  assert.match(failure(await editor.saveFromAgent()).message, /ほかで変更/);
  assert.equal(disk.files.get("/designs/open.nodi"), external);
  success(await editor.saveFromAgent("/designs/copy.nodi"));
  assert.deepEqual(savedNames("/designs/copy.nodi"), ["編集"]);
});

test("ドラッグ中と、別のファイル操作の途中は保存しない", async () => {
  const editor = openEditor();
  editor.beginPreview();
  assert.match(failure(await editor.saveFromAgent("/designs/a.nodi")).message, /ドラッグ中/);
  editor.finishPreview(false);
  const running = editor.saveFromAgent("/designs/a.nodi");
  assert.match(failure(await editor.saveFromAgent("/designs/b.nodi")).message, /別のファイル操作/);
  success(await running);
  assert.deepEqual([...disk.files.keys()], ["/designs/a.nodi"]);
});

test("MCP の保存要求は、文書が切り替わっていたり引数が不正なら保存しない", async () => {
  const session = createDocumentSession();
  const paths: (string | undefined)[] = [];
  const files = { create: () => Result.succeed(), open: async () => Result.succeed(),
    save: async (path?: string) => { paths.push(path); return openEditor().saveFromAgent(path); } };
  const send = (args: unknown, documentSessionId = session.info().documentSessionId) =>
    dispatchFileRequest(session.info, { method: "save_document", args, documentSessionId }, files);
  assert.equal((await send({ path: "/designs/a.nodi" }, "old")).ok, false);
  assert.equal((await send({ path: "" })).ok, false);
  assert.equal((await send({ overwrite: true })).ok, false);
  assert.deepEqual(paths, []);
  assert.equal((await send({ path: "/designs/a.nodi" })).ok, true);
  assert.equal((await send({})).ok, false);
  assert.deepEqual(paths, ["/designs/a.nodi", undefined]);
});
