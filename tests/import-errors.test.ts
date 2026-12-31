import assert from "node:assert/strict";
import { creationActions } from "../src/pages/editor/actions/creation.ts";
import { importSvgPaths } from "../src/document/svgPath.ts";
import { renderHook } from "./support/renderHook.tsx";
import { saveExport } from "../src/export/saveExport.ts";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";
import { afterEach, test, vi } from "vitest";
import { decodeImage, validateImageFile } from "../src/ipc/imageFiles.ts";

import { failure } from "./support/factories.ts";

afterEach(() => { vi.unstubAllGlobals(); });

test("空の画像は空であることを、大きすぎる画像は上限を伝える", () => {
  assert.equal(failure(validateImageFile({ type: "image/png", size: 0 })).message, "画像のファイルが空です");
  assert.equal(failure(validateImageFile({ type: "image/png", size: 5_000_001 })).message, "画像は 5 MB 以下にしてください");
});

test("SVG の取り込みは、拡張子の違い・空・大きすぎるファイルを分けて伝える", async () => {
  const editor = await renderHook(() => { const session = useEditorDocument(); return { session, creation: creationActions(session.editor, session.agentApi, session.state) }; });
  const errorFor = async (name: string, size: number) => {
    await editor.act(() => editor.current.creation.importSvg({ name, size, text: async () => "" } as File));
    return editor.current.session.state.error;
  };
  assert.equal(await errorFor("a.txt", 10), "SVGファイルを選んでください");
  assert.equal(await errorFor("a.svg", 0), "SVGのファイルが空です");
  assert.equal(await errorFor("a.svg", 1_000_001), "SVGは 1 MB 以下にしてください");
});

test("SVG の上限は、文字数ではなくバイト数で数える", () => {
  const parse = () => assert.fail("大きすぎる SVG は読まない");
  assert.equal(failure(importSvgPaths("あ".repeat(400_000), parse)).message, "SVGは 1 MB 以下にしてください");
  assert.equal(failure(importSvgPaths("", parse)).message, "SVGのファイルが空です");
});

test("画像を表示できないときの文は、繰り返しや Error: を含まない", async () => {
  vi.stubGlobal("Image", class { onerror = () => {}; set src(_: string) { this.onerror(); } });
  assert.equal(failure(await decodeImage("data:image/png;base64,AAAA")).message, "画像を表示できません");
});

test("保存の失敗の理由は、Error と文字列のどちらで届いても Error: を付けずに示す", async () => {
  const png = new Blob([], { type: "image/png" });
  for (const reason of [new Error("書き込めません"), "書き込めません"]) {
    const saved = await saveExport("png", { pickSave: async () => "/a.png", write: () => Promise.reject(reason) }, png, "a.png");
    assert.equal(failure(saved).message, "PNG を保存できません: 書き込めません");
  }
});
