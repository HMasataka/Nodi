import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Result } from "@praha/byethrow";
import { test } from "vitest";

import { createDocumentStore } from "../src/pages/editor/documentStore.ts";
import { dispatchFontSubsetRequest } from "../src/agent/sessionBridge.ts";
import type { Document } from "../src/document/types.ts";
import { fontActions } from "../src/pages/editor/actions/fonts.ts";
import { inspectorHandlers } from "./support/handlers.ts";
import { TextSections } from "../src/pages/editor/components/organisms/Inspector/TextSections.tsx";
import { addFont, setTextContent, subsetFont } from "../src/document/commands/index.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { component, document, failure, frame, instance, nodeOf, success, text } from "./support/factories.ts";
import { createFontSubsetter, keptCharacters } from "../src/document/fontSubset.ts";
import { fontCharacters, missingCharacters } from "../src/document/fontCharacters.ts";
import { testFontBytes, type TestFontOptions } from "./support/fontFile.ts";

const wasm = readFileSync("node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm");
const subsetter = () => createFontSubsetter(wasm);
/** 常用漢字の外の「鑿・鷗・麤・龘」と、外の Latin 以外の文字を持つフォント。 */
const FONT: TestFontOptions = { family: "明朝", characters: "Aあ亜鑿鷗麤龘Ж" };

function design(options: Partial<TestFontOptions> = {}, content = "鑿"): Document {
  const label = (id: string, value: string) => text({ id, content: value, style: { fontFamily: "default" } });
  const doc = { ...document(text({ id: "title", content, style: { fontFamily: "default" } }), instance({ id: "card", componentRef: "card-definition", overrides: { "card-label": { content: "麤" } } })),
    components: [component({ id: "card-definition", node: frame({ id: "card-root", children: [label("card-label", "鷗")] }) })] };
  const added = success(addFont(doc, testFontBytes({ ...FONT, ...options }))).document;
  const [title, ...rest] = added.children;
  return { ...added, children: [{ ...nodeOf(title, "text"), style: { ...nodeOf(title, "text").style, fontFamily: "明朝" } }, ...rest] };
}
const characters = (doc: Document) => [...fontCharacters(doc.fonts![0])!].map((code) => String.fromCodePoint(code)).sort().join("");

test("使っている文字（定義と上書きを含む）とよく使う文字を残し、ほかを外して小さくする", async () => {
  const doc = design();
  const { document: reduced, font } = success(subsetFont(doc, doc.fonts![0].id, await subsetter()));
  assert.equal(characters(reduced), [..."Aあ亜鑿鷗麤"].sort().join(""));
  assert.ok(font.source.length < doc.fonts![0].source.length);
  assert.notEqual(font.id, doc.fonts![0].id, "読み込み済みのフォントと見分けるため、ID を変える");
  assert.deepEqual([font.family, font.weight, font.style], ["明朝", [400, 400], "normal"]);
  assert.equal(keptCharacters(document()).has("亜".codePointAt(0)!), true);
  assert.match(failure(subsetFont(reduced, font.id, await subsetter())).message, /これ以上小さくできません/);
});

test("絞り込みを禁じたフォントと、文字を調べられないフォントは断る", async () => {
  const forbidden = design({ embedding: 0x0100 });
  assert.match(failure(subsetFont(forbidden, forbidden.fonts![0].id, await subsetter())).message, /許可していません/);
  const unknown = design({ characters: undefined });
  assert.match(failure(subsetFont(unknown, unknown.fonts![0].id, await subsetter())).message, /調べられません/);
  assert.match(failure(subsetFont(unknown, "missing", await subsetter())).message, /見つかりません/);
});

test("元のファイルを取り込み直すと、絞ったフォントと置き換わる。同じファイルの重複は断る", async () => {
  const doc = design();
  assert.match(failure(addFont(doc, testFontBytes(FONT))).message, /すでに埋め込まれています/);
  const reduced = success(subsetFont(doc, doc.fonts![0].id, await subsetter())).document;
  const restored = success(addFont(reduced, testFontBytes(FONT))).document;
  assert.equal(restored.fonts!.length, 1);
  assert.equal(characters(restored), characters(doc));
});

test("書体にない文字を調べ、プロパティと要素の情報に出す。太さと装飾ごとの書体で調べ、空白は数えない", () => {
  const doc = design({}, "鑿 謎\n謎A");
  const title = nodeOf(doc.children[0], "text");
  assert.equal(missingCharacters(title, doc.fonts), "謎");
  assert.equal(missingCharacters({ ...title, marks: [{ start: 2, end: 3, fontFamily: "default" }, { start: 4, end: 5, code: true }] }, doc.fonts), "");
  assert.equal(missingCharacters({ ...title, style: { ...title.style, fontFamily: "default" } }, doc.fonts), "");
  const bold = success(addFont(doc, testFontBytes({ family: "明朝", weight: 700, characters: "謎" }))).document;
  assert.equal(missingCharacters(title, bold.fonts), "謎");
  assert.equal(missingCharacters({ ...title, style: { ...title.style, fontWeight: 800 } }, bold.fonts), "鑿A");
  assert.match(renderToStaticMarkup(<TextSections {...inspectorHandlers} node={title} fonts={doc.fonts} />), /missing-characters-list">謎</);
  assert.doesNotMatch(renderToStaticMarkup(<TextSections {...inspectorHandlers} node={title} />), /missing-characters/);
  const { api } = agentEditor(doc);
  assert.equal(success(api.getElement("title")).missingCharacters, "謎");
  assert.equal("missingCharacters" in success(agentEditor(success(setTextContent(doc, "title", "鑿"))).api.getElement("title")), false);
});

test("画面の操作は1回の変更として残り、取り消せる。部品を読み込む間に文書が切り替わったら何もしない", async () => {
  const store = createDocumentStore();
  store.recordDocument(design());
  const [before] = store.design().fonts!;
  let finish = () => {};
  const gate = new Promise<void>((resolve) => { finish = resolve; });
  const actions = fontActions(store, async () => { await gate; return Result.succeed(await subsetter()); });
  actions.onSubset(before.id);
  finish();
  for (let turn = 0; turn < 50 && store.design().fonts![0] === before; turn += 1) await new Promise((resolve) => { setTimeout(resolve, 5); });
  assert.ok(store.design().fonts![0].source.length < before.source.length);
  store.stepHistory("undo");
  assert.deepEqual(store.design().fonts, [before]);
});

test("MCP の subset_font は新しい ID と大きさを返す。待つ間に文書が切り替わったら変えない", async () => {
  const editor = agentEditor(design());
  const [{ id }] = editor.document.fonts!;
  let documentSessionId = "one";
  const session = () => ({ documentSessionId, filePath: null, documentName: "", ready: true });
  const request = (args: unknown, load = async () => Result.succeed(await subsetter())) => dispatchFontSubsetRequest(() => editor.api, session, { method: "subset_font", args, documentSessionId: "one" }, load);
  const { document: unchanged } = editor;
  assert.equal((await request({ id: "missing" })).ok, false);
  assert.equal((await request({ id }, async () => { documentSessionId = "two"; return Result.succeed(await subsetter()); })).ok, false);
  assert.equal(editor.document, unchanged);
  documentSessionId = "one";
  const data = responseData<{ id: string; bytes: number; previousId: string; previousBytes: number }>(await request({ id }));
  assert.deepEqual([data.id, data.previousId], [editor.document.fonts![0].id, id]);
  assert.ok(data.bytes < data.previousBytes);
});
