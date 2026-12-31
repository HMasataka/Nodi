import assert from "node:assert/strict";
import { test } from "vitest";

import { collectNodes } from "../src/document/documentNodes.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { addTextStyleFrom, applyTextStyle, bindVariable, editInstanceOverride, removeFont, removeTextStyle, removeVariable, setInstanceOverride, setNumberVariable, setTextStyle, updateTextStyle } from "../src/document/commands/index.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { component, document, failure, frame, instance, success, text } from "./support/factories.ts";
import type { Document, InstanceNode, SharedTextStyle, TextNode, Variable } from "../src/document/types.ts";
import { overrideValueIssues, parseDocument, serializeDocument } from "../src/persistence/format.ts";

const size: Variable = { id: "vr_size", name: "Size", type: "number", value: 20, themes: { Dark: 24 } };
const heading: SharedTextStyle = { id: "ts_heading", name: "Heading", fontFamily: "serif", fontWeight: 700, fontSize: 20, lineHeight: 1.2, letterSpacing: 1, variableRefs: { fontSize: "vr_size" } };
const body: SharedTextStyle = { id: "ts_body", name: "Body", fontFamily: "system", fontWeight: 400, fontSize: 12, lineHeight: 1.6, letterSpacing: 0 };

const design = (): Document => ({
  ...document(
    text({ id: "title" }),
    frame({ id: "dark", theme: "Dark", children: [text({ id: "dark-title" })] }),
    instance({ id: "card", componentRef: "cp" }),
  ),
  components: [component({ id: "cp", node: frame({ id: "root", children: [text({ id: "label" })] }) })],
  themes: ["Light", "Dark"], variables: [size], textStyles: [heading, body],
});
const applied = () => ["title", "dark-title"].reduce((current, id) => success(applyTextStyle(current, id, "ts_heading")), design());
const textOf = (document: Document, id: string) => collectNodes(document.children).find((node) => node.id === id) as TextNode;
const resolvedStyle = (document: Document, id: string) => textOf(resolveDocumentLayout(document), id).style;

test("文字スタイルを当てると書式だけが変わり、参照する変数はフレームのテーマの値になる", () => {
  const next = applied();
  const { color } = textOf(design(), "title").style;
  assert.partialDeepStrictEqual(textOf(next, "title"), { textStyle: { id: "ts_heading" }, style: { fontFamily: "serif", fontWeight: 700, fontSize: 20, lineHeight: 1.2, letterSpacing: 1, color } });
  assert.equal(resolvedStyle(next, "title").fontSize, 20);
  assert.equal(resolvedStyle(next, "dark-title").fontSize, 24);
  assert.deepEqual(success(parseDocument(success(serializeDocument(next)))), next);
});

test("直接変えた項目だけが文字スタイルより優先され、当て直すと戻る", () => {
  const edited = success(setTextStyle(applied(), "title", { fontSize: 40, color: "#ff0000" }));
  assert.deepEqual(textOf(edited, "title").textStyle, { id: "ts_heading", changed: ["fontSize"] });
  const changed = success(updateTextStyle(edited, "ts_heading", { lineHeight: 2, fontSize: 30 }));
  assert.partialDeepStrictEqual(resolvedStyle(changed, "title"), { fontSize: 40, lineHeight: 2 });
  assert.equal(changed.textStyles![0].variableRefs, undefined, "値を直接変えたら、文字スタイルの変数の参照を外す");
  assert.partialDeepStrictEqual(textOf(success(applyTextStyle(changed, "title", "ts_heading")), "title"), { textStyle: { id: "ts_heading" }, style: { fontSize: 30 } });
  const bound = success(bindVariable(success(applyTextStyle(design(), "title", "ts_body")), "title", "fontSize", "vr_size"));
  assert.equal(resolvedStyle(bound, "title").fontSize, 20, "要素から参照した変数は文字スタイルより優先する");
});

test("変数の値を変えると、文字スタイルとそれを使うテキストの値もそろう", () => {
  const next = success(setNumberVariable(applied(), "vr_size", 32));
  assert.equal(next.textStyles![0].fontSize, 32);
  assert.equal(textOf(next, "title").style.fontSize, 32);
  assert.match(failure(setNumberVariable(applied(), "vr_size", 0)).message, /0 にできません/);
  assert.equal(success(removeVariable(applied(), "vr_size")).variables![0].deleted, true, "文字スタイルだけが使う変数も残す");
});

test("文字スタイルを削除すると、使っていたテキストに値と変数の参照を写す", () => {
  const edited = success(setTextStyle(applied(), "title", { fontWeight: 400 }));
  const next = success(removeTextStyle(edited, "ts_heading"));
  assert.deepEqual(next.textStyles, [body]);
  assert.partialDeepStrictEqual(textOf(next, "title"), { variableRefs: { fontSize: "vr_size" }, style: { fontFamily: "serif", fontWeight: 400 } });
  assert.equal(textOf(next, "title").textStyle, undefined);
  for (const id of ["title", "dark-title"]) assert.deepEqual(resolvedStyle(next, id), resolvedStyle(edited, id));
});

test("インスタンスでは書式の項目だけを上書きでき、文字スタイルの上書きも削除で見た目を保つ", () => {
  const label = text({ id: "label", textStyle: { id: "ts_body" }, style: { fontFamily: "system", fontSize: 12, lineHeight: 1.6 } });
  const definition: Document = { ...design(), components: [component({ id: "cp", node: frame({ id: "root", children: [label] }) })] };
  const overridden = (document: Document) => (document.children[2] as InstanceNode).overrides.label;
  const shown = (document: Document) => collectNodes(resolveDocumentLayout(resolveDocumentInstances(document)).children).find((node) => node.type === "text" && node.id.includes("label")) as TextNode;

  const resized = success(editInstanceOverride(definition, "card", "label", label, (current, id) => setTextStyle(current, id, { fontSize: 50 }), overrideValueIssues));
  assert.deepEqual(overridden(resized), { style: { fontSize: 50 } });
  assert.partialDeepStrictEqual(shown(success(updateTextStyle(resized, "ts_body", { lineHeight: 3 }))).style, { fontSize: 50, lineHeight: 3 });

  const swapped = success(editInstanceOverride(definition, "card", "label", label, (current, id) => applyTextStyle(current, id, "ts_heading"), overrideValueIssues));
  assert.equal(shown(swapped).style.fontFamily, "serif");
  const base = shown(swapped);
  const swappedAndResized = success(setInstanceOverride(swapped, "card", "label", { style: { fontSize: 50 } }, overrideValueIssues));
  assert.partialDeepStrictEqual(shown(swappedAndResized).style, { fontFamily: "serif", fontSize: 50 });
  assert.deepEqual(base.textStyle, { id: "ts_heading" });
  const removed = success(removeTextStyle(swapped, "ts_heading"));
  assert.deepEqual(shown(removed).style, shown(swapped).style);
  success(serializeDocument(removed));
});

test("今の書式から文字スタイルを作り、使っている書体は外せない", () => {
  const { document: next, textStyle } = success(addTextStyleFrom(success(bindVariable(design(), "title", "fontSize", "vr_size")), "title"));
  assert.partialDeepStrictEqual(textStyle, { name: "文字スタイル 1", fontSize: 20, variableRefs: { fontSize: "vr_size" } });
  assert.partialDeepStrictEqual(textOf(next, "title"), { textStyle: { id: textStyle.id } });
  assert.equal(textOf(next, "title").variableRefs, undefined);
  const font = { id: "ft", family: "Brand", style: "normal" as const, weight: [400, 400] as [number, number], source: "data:font/ttf;base64,AAAA" };
  assert.match(failure(removeFont({ ...design(), fonts: [font], textStyles: [{ ...body, fontFamily: "Brand" }] }, "ft")).message, /1 個の文字スタイル/);
});

test("ない文字スタイル・ない変数・種類の違う変数への参照は保存できない", () => {
  const issue = (patch: Partial<Document>) => JSON.stringify(failure(serializeDocument({ ...applied(), ...patch })));
  assert.match(issue({ textStyles: [body] }), /文字スタイルが見つかりません: ts_heading/);
  assert.match(issue({ variables: [] }), /変数が見つかりません: vr_size/);
  assert.match(issue({ textStyles: [{ ...heading, variableRefs: { font: "vr_size" } }] }), /フォントの変数/);
});

test("MCP で文字スタイルを追加・変更・適用・削除する", () => {
  const { api } = agentEditor(document(text({ id: "title" })));
  const call = <T,>(method: string, input: object) => responseData<T>(dispatchAgentRequest(api, method, input));
  const added = call<SharedTextStyle>("add_text_style", { name: "Title", fontSize: 32 });
  call("apply_text_style", { id: "title", textStyleId: added.id });
  assert.equal(call<SharedTextStyle>("update_text_style", { id: added.id, fontSize: 36 }).fontSize, 36);
  assert.partialDeepStrictEqual(call("get_element", { id: "title" }), { textStyle: { id: added.id }, style: { fontSize: 36 } });
  call("remove_text_style", { id: added.id });
  assert.deepEqual(call("list_text_styles", {}), { textStyles: [] });
  assert.partialDeepStrictEqual(call("get_element", { id: "title" }), { style: { fontSize: 36 } });
});
