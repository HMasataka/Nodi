import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";

import { readRecoveryDraft } from "../src/persistence/recovery.ts";
import { renderHook } from "./support/renderHook.tsx";
import { serializeDocument } from "../src/persistence/format.ts";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";
import { component, document, failure, frame, instance, rectangle, success } from "./support/factories.ts";

const disk = vi.hoisted(() => ({ files: new Map<string, string>(), openPath: null as string | null }));

vi.mock("../src/ipc/documentFiles.ts", () => ({
  documentFiles: {
    pickOpen: async () => disk.openPath,
    pickSave: async () => "/designs/saved.nodi",
    read: async (path: string) => disk.files.get(path) ?? Promise.reject(new Error("ファイルがありません")),
    write: async (path: string, contents: string) => { disk.files.set(path, contents); },
  },
}));

vi.mock("../src/ipc/recoveryFiles.ts", () => ({ recoveryFiles: { read: async () => null, write: async () => {}, clear: async () => {} } }));

const definition = component({ id: "cp1", node: frame({ id: "root", children: [rectangle({ id: "r" })] }) });
const VALID = success(serializeDocument({ ...document(instance({ overrides: { r: { opacity: 0.5 } } })), components: [definition] }));
const INVALID_OVERRIDE = VALID.replace('"opacity": 0.5', '"opacity": 5');

beforeEach(() => { disk.files.clear(); disk.openPath = null; });

test("上書きの値が不正な文書を開くと位置と理由を示し、そのあともファイルを開いて保存できる", async () => {
  disk.files.set("/designs/broken.nodi", INVALID_OVERRIDE);
  disk.files.set("/designs/valid.nodi", VALID);
  const editor = await renderHook(useEditorDocument);
  disk.openPath = "/designs/broken.nodi";
  await editor.act(() => editor.current.openFile());
  assert.match(editor.current.error ?? "", /^children\.0\.overrides\.r\.opacity: .+/);
  disk.openPath = "/designs/valid.nodi";
  await editor.act(() => editor.current.openFile());
  assert.equal(editor.current.error, null);
  assert.equal(editor.current.filePath, "/designs/valid.nodi");
  disk.files.delete("/designs/valid.nodi");
  await editor.act(() => editor.current.saveFile());
  assert.equal(disk.files.get("/designs/valid.nodi"), VALID);
});

test("上書きの値が不正な復元データも、位置と理由を示して失敗を返す", async () => {
  const contents = JSON.stringify({ version: 1, sourcePath: null, contents: INVALID_OVERRIDE });
  const draft = await readRecoveryDraft({ read: async () => contents, write: async () => {}, clear: async () => {} });
  assert.match(failure(draft).message, /^children\.0\.overrides\.r\.opacity: .+/);
});
