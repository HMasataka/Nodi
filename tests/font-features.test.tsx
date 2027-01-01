import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test, vi } from "vitest";

import { applyOverride } from "../src/document/overrides.ts";
import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { layoutTextLines } from "../src/rendering/textLayout.ts";
import type { TextNode } from "../src/document/types.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document as documentOf, success, text } from "./support/factories.ts";
import { fontFeatureSettings, withEditorText, withFontFeatures } from "../src/rendering/fontFeatures.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

type TextValues = Omit<Partial<TextNode>, "style"> & { style?: Partial<TextNode["style"]> };
const label = ({ style, ...values }: TextValues = {}) => text({ id: "label", width: 54, content: "一二三四五六七八", ...values, style: { fontSize: 10, ...style } });

/** WebKit と同じく、文書の中にあるときだけ、`font` が変わった時点の機能で幅を返す Canvas。文字詰めでは半分の幅になる。 */
function webkitCanvas() {
  const events: string[] = [];
  let font = "";
  let applied = "";
  const canvas = { style: { fontFeatureSettings: "", display: "", set cssText(_value: string) { this.fontFeatureSettings = ""; this.display = ""; }, get cssText() { return ""; } },
    isConnected: false, remove() { events.push("外す"); canvas.isConnected = false; } };
  const context = { canvas,
    get font() { return font; },
    set font(value: string) { if (value !== font) applied = canvas.isConnected ? canvas.style.fontFeatureSettings : ""; font = value; },
    measureText: (value: string) => ({ width: value.length * (applied.includes("palt") ? 5 : 10) }) };
  vi.stubGlobal("document", { body: { append: (item: typeof canvas) => { events.push("置く"); item.isConnected = true; } } });
  return { events, context: context as unknown as CanvasRenderingContext2D };
}

test("折り返しに機能を使った文字の幅を使い、終われば Canvas を元に戻す", () => {
  const { events, context } = webkitCanvas();
  const lines = (style: Partial<TextNode["style"]>) => layoutTextLines(context, label({ style })).lines.map(({ fragments }) => fragments[0].text);
  assert.deepEqual(lines({}), ["一二三四五", "六七八"]);
  assert.deepEqual(events, [], "使わなければ文書に触らない");
  assert.deepEqual(lines({ fontFeatures: ["palt"] }), ["一二三四五六七八"]);
  assert.deepEqual(events, ["置く", "外す"]);
  assert.deepEqual(lines({}), ["一二三四五", "六七八"], "後のテキストに機能が残らない");
  assert.throws(() => withFontFeatures(context, label({ style: { fontFeatures: ["tnum"] } }), () => JSON.parse("{")));
  assert.equal(events.length, 4, "途中で失敗しても外す");
  vi.unstubAllGlobals();
});

test("文字を描く間は、機能を使わなくても Canvas を文書に置き、終われば外す", () => {
  const { events, context } = webkitCanvas();
  withEditorText(context, label(), () => assert.equal(context.canvas.isConnected, true));
  assert.deepEqual(events, ["置く", "外す"]);
  assert.throws(() => withEditorText(context, label(), () => JSON.parse("{")));
  assert.equal(context.canvas.isConnected, false, "途中で失敗しても外す");
  vi.unstubAllGlobals();
});

test("編集画面には CSS で同じ機能を渡し、縦書きでは文字詰めを使わない", () => {
  const both = label({ style: { fontFeatures: ["tnum", "palt"] } });
  assert.equal(fontFeatureSettings(both), '"tnum", "palt"');
  assert.equal(fontFeatureSettings(label({ style: { fontFeatures: ["tnum", "palt"], writingMode: "vertical" } })), '"tnum"');
  const markup = (node: TextNode) => renderToStaticMarkup(<CanvasNode node={node} selectedId={null} interaction={canvasInteraction} />);
  assert.match(markup(both), /font-feature-settings:&quot;tnum&quot;, &quot;palt&quot;/);
  assert.doesNotMatch(markup(label()), /font-feature-settings/);
});

test("MCP・Undo・上書き・保存と再読込で保たれ、並びは決まった順にそろう", () => {
  const editor = agentEditor(documentOf(label()));
  const request = (fontFeatures: string[] | null) => dispatchAgentRequest(editor.api, "set_text_style", { id: "label", fontFeatures });
  const featuresOf = (response: ReturnType<typeof request>) => (responseData(response).style as TextNode["style"]).fontFeatures;
  assert.deepEqual(featuresOf(request(["palt", "tnum", "palt"])), ["tnum", "palt"]);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal("fontFeatures" in (undo(editor.history).present.children[0] as TextNode).style, false);
  assert.equal("fontFeatures" in (applyOverride(editor.document.children[0], { style: { fontFeatures: null } }) as TextNode).style, false);
  assert.equal(request(["liga"]).ok, false);
  assert.equal(featuresOf(request([])), undefined);
  assert.equal(serializeDocument(documentOf(label({ style: { fontFeatures: ["palt", "tnum"] } }))).type, "Failure");
});
