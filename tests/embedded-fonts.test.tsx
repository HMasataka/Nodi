import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { CanvasNodes } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { createAgentApi } from "../src/agent/api.ts";
import { createHistory } from "../src/document/history.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { fontChoices } from "../src/pages/editor/components/molecules/FontPicker/FontPicker.tsx";
import { readFontFile } from "../src/document/fontFile.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { resolvedTextFont } from "../src/document/textFonts.ts";
import { TextStyleEditor } from "../src/pages/editor/components/molecules/TextStyleEditor/TextStyleEditor.tsx";
import { addFont, removeFont, setInstanceOverride, setTextStyle } from "../src/document/commands/index.ts";
import { component, document, failure, frame, instance, success, text } from "./support/factories.ts";
import type { Document, EmbeddedFont } from "../src/document/types.ts";
import { overrideValueIssues, parseDocument, serializeDocument } from "../src/persistence/format.ts";
import { testFontBytes, testFontSource } from "./support/fontFile.ts";

const interaction = { onNodePointerDown() {}, onResizePointerDown() {}, onNodePointerMove() {}, onNodePointerUp() {}, onImageError() {} };

function withFonts(doc: Document, ...files: Parameters<typeof testFontSource>[0][]): Document {
  return files.reduce((current, file) => success(addFont(current, testFontSource(file))).document, doc);
}

test("ttf・otf からファミリ名・太さ・斜体を読み、可変フォントは太さの範囲を読む。woff2 や壊れたファイルは断る", () => {
  assert.deepEqual(success(readFontFile(testFontBytes({ family: "Inter", weight: 600 }))), { family: "Inter", style: "normal", weight: [600, 600], format: "ttf" });
  assert.equal(success(readFontFile(testFontBytes({ family: "x", legacyFamily: "Old Sans" }))).family, "Old Sans");
  assert.equal(success(readFontFile(testFontBytes({ family: "Inter", italic: true }))).style, "italic");
  assert.deepEqual(success(readFontFile(testFontBytes({ family: "Inter", weightAxis: [100, 900] }))).weight, [100, 900]);
  assert.equal(success(readFontFile(testFontBytes({ family: "Noto", signature: "otf" }))).format, "otf");
  assert.match((readFontFile(testFontBytes({ family: "Inter", signature: "woff2" })) as { error: Error }).error.message, /woff2/);
  assert.equal(readFontFile(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])).type, "Failure");
});

/** 指定したテーブルを、ファイルの末尾にある長さ `length` のテーブルに書き換える。 */
function withTableLength(bytes: Uint8Array, name: string, length: number): Uint8Array {
  const view = new DataView(bytes.buffer);
  for (let record = 12; record < 12 + view.getUint16(4) * 16; record += 16) {
    if (String.fromCharCode(...bytes.subarray(record, record + 4)) !== name) continue;
    view.setUint32(record + 8, bytes.length - length);
    view.setUint32(record + 12, length);
  }
  return bytes;
}

test("テーブルが空や短すぎるフォントと、途中で切れたフォントは、例外にせず壊れているとして断る", () => {
  const font = () => testFontBytes({ family: "Inter", weightAxis: [100, 900] });
  for (const name of ["cmap", "head", "name", "OS/2", "fvar"]) {
    for (const length of [0, 3]) {
      assert.match(failure(addFont(document(), withTableLength(font(), name, length))).message, /壊れています/, `${name} ${length}`);
    }
  }
  for (let length = 0; length < font().length; length += 1) {
    assert.equal(addFont(document(), font().slice(0, length)).type, "Failure", String(length));
  }
});

test("フォントを埋め込み、同じファミリ・斜体・太さの重複と組み込みの書体と紛れる名前は断る", () => {
  const { document: doc, font } = success(addFont(document(), testFontBytes({ family: "Inter", weightAxis: [100, 900] })));
  assert.match(font.id, /^ft_/);
  assert.deepEqual([font.family, font.style, font.weight, font.source.startsWith("data:font/ttf;base64,")], ["Inter", "normal", [100, 900], true]);
  assert.equal(success(addFont(doc, testFontSource({ family: "Inter", weightAxis: [100, 900], italic: true }))).document.fonts?.length, 2);
  assert.match((addFont(doc, testFontSource({ family: "Inter", weightAxis: [100, 900] })) as { error: Error }).error.message, /すでに埋め込まれています/);
  assert.equal(addFont(document(), testFontSource({ family: "Serif" })).type, "Failure");
  assert.equal(success(addFont(document(), testFontBytes({ family: "Noto", signature: "otf" }))).font.source.startsWith("data:font/otf;base64,"), true);
  assert.equal(addFont(document(), "data:font/ttf;base64,AAAA").type, "Failure");
});

test("埋め込んだフォントを保存し、太さごとのファイルは数値、可変フォントは範囲で書く。知らない書体・重複・壊れたデータは読み込みで断る", () => {
  const doc = { ...withFonts(document(text({ id: "title", style: { fontFamily: "Inter" } })), { family: "Inter", weight: 700 }, { family: "Inter", weightAxis: [100, 900], italic: true }) };
  const json = JSON.parse(success(serializeDocument(doc)));
  assert.deepEqual(json.fonts.map(({ family, style, weight }: { family: string; style?: string; weight: unknown }) => [family, style, weight]),
    [["Inter", undefined, 700], ["Inter", "italic", [100, 900]]]);
  assert.equal(json.children[0].style.fontFamily, "Inter");
  assert.deepEqual(success(parseDocument(JSON.stringify(json))), doc);
  const font = json.fonts[0];
  const broken = [
    { ...json, children: [{ ...json.children[0], style: { ...json.children[0].style, fontFamily: "Missing" } }] },
    { ...json, fonts: [font, { ...font }] },
    { ...json, fonts: [{ ...font, family: "monospace" }] },
    { ...json, fonts: [{ ...font, source: "data:font/woff2;base64,AAAA" }] },
    { ...json, fonts: [{ ...font, weight: [900, 100] }] },
    { ...json, fonts: [] },
  ];
  for (const value of broken) assert.equal(parseDocument(JSON.stringify(value)).type, "Failure", JSON.stringify(value.fonts?.map((item: { family: string }) => item.family)));
  // 埋め込みのない文書は fonts を書かない。
  assert.equal("fonts" in JSON.parse(success(serializeDocument(document(text())))), false);
});

test("テキストとインスタンスの上書きの書体に、埋め込んだファミリ名を指定でき、知らない名前はエラーにする", () => {
  const card = component({ id: "cp_card", name: "カード", node: frame({ id: "card-root", children: [text({ id: "card-title" })] }) });
  const doc = withFonts({ ...document(text({ id: "label" }), instance({ id: "use", componentRef: "cp_card" })), components: [card] }, { family: "Inter" });
  const styled = success(setTextStyle(doc, "label", { fontFamily: "Inter" })).children[0];
  assert.equal(styled.type === "text" ? styled.style.fontFamily : undefined, "Inter");
  assert.match((setTextStyle(doc, "label", { fontFamily: "Missing" }) as { error: Error }).error.message, /Missing/);
  assert.equal(setInstanceOverride(doc, "use", "card-title", { style: { fontFamily: "Inter" } }, overrideValueIssues).type, "Success");
  assert.equal(setInstanceOverride(doc, "use", "card-title", { style: { fontFamily: "Missing" } }, overrideValueIssues).type, "Failure");
});

test("使っているファミリの最後のファイルは外せず、ほかに同じファミリのファイルがあるか使っていなければ外せる", () => {
  const doc = withFonts(document(text({ id: "label", style: { fontFamily: "Inter" } })), { family: "Inter", weight: 400 }, { family: "Inter", weight: 700 });
  const [regular, bold] = doc.fonts as EmbeddedFont[];
  const remaining = success(removeFont(doc, regular.id));
  assert.deepEqual(remaining.fonts?.map((font) => font.id), [bold.id]);
  assert.match((removeFont(remaining, bold.id) as { error: Error }).error.message, /1 個のテキスト/);
  const unused = withFonts(document(), { family: "Inter" });
  assert.equal("fonts" in success(removeFont(unused, unused.fonts![0].id)), false);
  assert.equal(removeFont(unused, "ft_missing").type, "Failure");
});

test("編集画面と PNG は埋め込んだフォントを登録した名前で描き、PNG は読み込みを待ってから測る", async () => {
  assert.match(resolvedTextFont({ fontFamily: "Inter", fontWeight: 600 }).fontFamily, /^"Nodi Embedded Inter", "Avenir Next"/);
  assert.equal(resolvedTextFont({ fontFamily: "serif", fontWeight: 400 }).fontFamily, 'Georgia, "Times New Roman", serif');
  const label = text({ id: "label", name: "見出し", content: "Hello", style: { fontFamily: "Inter" } });
  assert.match(renderToStaticMarkup(<CanvasNodes nodes={[label]} selectedId={null} interaction={interaction} />), /font-family:&quot;Nodi Embedded Inter&quot;/);

  const events: string[] = [];
  const ctx = new Proxy({ letterSpacing: "0px", measureText: (value: string) => { events.push("measure"); return { width: value.length * 8 }; } } as Record<string | symbol, unknown>, {
    get: (target, key) => key in target ? target[key] : key === "fillText" ? () => events.push(`fill ${String(target.font)}`) : () => ({ addColorStop() {} }),
    set: (target, key, value) => { target[key] = value; return true; },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"], { type: "image/png" })) };
  const fonts = withFonts(document(), { family: "Inter" }).fonts!;
  const environment = {
    createCanvas: () => canvas as unknown as HTMLCanvasElement, loadImage: async () => ({ naturalWidth: 1, naturalHeight: 1 }) as HTMLImageElement,
    loadFonts: async (loading: readonly EmbeddedFont[]) => { events.push(`load ${loading.map((font) => font.family).join(",")}`); return { type: "Success" as const, value: undefined }; },
  };
  success(await renderSingleFramePng(frame({ id: "screen", children: [{ ...label, widthConstraint: { mode: "hug" } }] }), environment, { fonts }));
  assert.equal(events[0], "load Inter");
  assert.ok(events.some((event) => event.startsWith("fill ") && event.includes('"Nodi Embedded Inter"')));
  const failing = { ...environment, loadFonts: async () => ({ type: "Failure" as const, error: new Error("フォントを読み込めません: Inter") }) };
  assert.match((await renderSingleFramePng(frame({ id: "screen" }), failing, { fonts }) as { error: Error }).error.message, /Inter/);
});

test("プロパティの書体の候補に、組み込みの書体と埋め込んだファミリ名を分けて並べ、検索で絞る", () => {
  const markup = renderToStaticMarkup(<TextStyleEditor node={text({ style: { fontFamily: "Inter" } })} fontFamilies={["Inter", "Noto Sans JP"]} onChange={() => {}} />);
  assert.match(markup, /<span class="font-picker-value">Inter<\/span>/);
  assert.deepEqual(fontChoices(["Inter", "Noto Sans JP"], ""), { builtin: ["default", "system", "serif", "monospace"], embedded: ["Inter", "Noto Sans JP"] });
  assert.deepEqual(fontChoices(["Inter", "Noto Sans JP"], "noto"), { builtin: [], embedded: ["Noto Sans JP"] });
  assert.deepEqual(fontChoices(["Inter"], "セリフ").builtin, ["serif"], "組み込みは表示名でも探せる");
});

test("MCP でフォントを埋め込み・一覧し・書体に使い・外す。get_state はフォントのデータを返さない", () => {
  let current: Document = document(text({ id: "label" }));
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; } });
  const added = dispatchAgentRequest(api, "add_font", { source: testFontSource({ family: "Inter", weightAxis: [100, 900] }) });
  assert.equal(added.ok, true);
  assert.deepEqual([added.data.family, added.data.weight, typeof added.data.bytes, "source" in added.data], ["Inter", [100, 900], "number", false]);
  assert.equal(dispatchAgentRequest(api, "add_font", { source: "data:font/ttf;base64,AAAA" }).ok, false);
  const listed = dispatchAgentRequest(api, "list_fonts", {});
  assert.deepEqual([listed.data.builtin, listed.data.fonts.map((font: { family: string }) => font.family)], [["default", "system", "serif", "monospace"], ["Inter"]]);
  assert.equal(dispatchAgentRequest(api, "set_text_style", { id: "label", fontFamily: "Inter" }).data.style.fontFamily, "Inter");
  assert.equal(dispatchAgentRequest(api, "set_text_style", { id: "label", fontFamily: "Missing" }).ok, false);
  const state = dispatchAgentRequest(api, "get_state", {});
  assert.equal("fonts" in state.data.document, false);
  assert.equal(state.data.fonts[0].id, added.data.id);
  assert.equal(dispatchAgentRequest(api, "remove_font", { id: added.data.id }).ok, false);
  assert.equal(dispatchAgentRequest(api, "set_text_style", { id: "label", fontFamily: "default" }).ok, true);
  assert.equal(dispatchAgentRequest(api, "remove_font", { id: added.data.id }).data.deleted, true);
  assert.equal(current.fonts, undefined);
});
