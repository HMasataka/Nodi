import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector";
import { inspectorHandlers } from "./support/handlers.ts";
import { noOperation } from "./support/handlers.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { component, document, frame, instance, nodeOf, rectangle, success, text } from "./support/factories.ts";
import { createComponent, detachInstance, expandRepeat, removeComponent, removeComponentVariant, setRepeat, updateComponentProperty } from "../src/document/commands/index.ts";
import { type Document, type DocumentNode, type Repeat } from "../src/document/types.ts";
import { overrideValueIssues, parseDocument, serializeDocument } from "../src/persistence/format.ts";
import { redo, undo } from "../src/document/history.ts";

const row = component({ id: "row", name: "行", node: frame({ id: "row-root", width: 200, height: 30, children: [
  text({ id: "title", name: "品名", content: "見出し" }), rectangle({ id: "mark", name: "印", style: { fill: "#eeeeee" } }),
] }), properties: [{ name: "size", values: ["s", "m"] }], variants: [{ values: { size: "s" }, overrides: {} }, { values: { size: "m" }, overrides: { "row-root": { height: 60 } } }] });
const repeat: Repeat = { componentRef: "row", fields: [
  { name: "品名", target: "title", attribute: "content" }, { name: "色", target: "title", attribute: "fill" },
  { name: "印", target: "mark", attribute: "visible" }, { name: "大きさ", attribute: "variant" },
], rows: [{ 品名: "りんご", 色: "#ff0000", 印: false }, { 品名: "みかん", 大きさ: { size: "m" } }, {}] };
const design = (value: Repeat | undefined = repeat): Document => ({
  ...document(frame({ id: "list", layoutMode: "vertical", children: [text({ id: "heading", content: "一覧" })], ...(value ? { repeat: value } : {}) })), components: [row] });
const resolvedRows = (value: Document) => nodeOf(resolveDocumentInstances(value).children[0], "frame").children.slice(1).map((node) => nodeOf(node, "frame"));
const summary = (rows: DocumentNode[]) => rows.map((node) => {
  const [title, mark] = nodeOf(node, "frame").children;
  return [nodeOf(title, "text").content, nodeOf(title, "text").style.color, mark.visible, node.height];
});

test("フレームの子の後に、行の数だけコンポーネントを並べ、ない項目は定義の値のまま描く", () => {
  const color = nodeOf(text(), "text").style.color;
  assert.deepEqual(summary(resolvedRows(design())), [["りんご", "#ff0000", false, 30], ["みかん", color, true, 60], ["見出し", color, true, 30]]);
  assert.equal(resolvedRows(design({ ...repeat, rows: repeat.rows.slice(0, 1) })).length, 1);
  assert.equal("repeat" in resolveDocumentInstances(design()).children[0], false);
  assert.equal(new Set(resolvedRows(design()).map((node) => node.id)).size, 3);
  // 定義を変えると、値を入れていない属性は全行で変わる。
  const changed = { ...design(), components: [{ ...row, node: { ...nodeOf(row.node, "frame"), opacity: 0.5 } }] };
  assert.ok(resolvedRows(changed).every((node) => node.opacity === 0.5));
});

test("行ごとの通常のインスタンスに変えても、見た目は変わらない", () => {
  const expanded = success(expandRepeat(design(), "list"));
  const list = nodeOf(expanded.children[0], "frame");
  assert.equal(list.repeat, undefined);
  assert.deepEqual(list.children.map((node) => node.type), ["text", "instance", "instance", "instance"]);
  assert.deepEqual(summary(resolvedRows(expanded)), summary(resolvedRows(design())));
  success(serializeDocument(expanded));
});

test("繰り返しを含むコンポーネントのインスタンスも描け、切り離すと行が通常の要素になる", () => {
  const created = success(createComponent(design(), { sourceId: "list", name: "表" }));
  const placed = { ...created.document, children: [instance({ id: "table", componentRef: created.component.id })] };
  assert.equal(resolvedRows(placed).length, 3);
  const detached = nodeOf(success(detachInstance(placed, "table")).node, "frame");
  assert.equal(detached.repeat, undefined);
  assert.equal(detached.children.length, 4);
  success(serializeDocument(placed));
  // 定義どうしが繰り返しで参照し合う文書は拒否する。
  const cyclic = { ...document(), components: [component({ id: "loop", node: frame({ id: "loop-root", repeat: { componentRef: "loop", fields: [], rows: [{}] } }) })] };
  assert.equal(serializeDocument(cyclic).type, "Failure");
});

test("使っているコンポーネントと組み合わせは消せず、組み合わせの値の名前を変えると行の値も変わる", () => {
  assert.equal(removeComponent(design({ ...repeat, rows: [] }), "row").type, "Failure");
  assert.equal(removeComponentVariant(design(), "row", { size: "m" }).type, "Failure");
  const renamed = success(updateComponentProperty(design(), "row", "size", { name: "サイズ", renames: { m: "大" } }));
  assert.deepEqual(nodeOf(renamed.children[0], "frame").repeat?.rows[1].大きさ, { サイズ: "大" });
});

test("定義に合わない項目と値は、編集でも読み込みでも拒否する", () => {
  const invalid: Repeat[] = [
    { ...repeat, componentRef: "missing" },
    { ...repeat, fields: [{ name: "x", target: "missing", attribute: "content" }], rows: [] },
    { ...repeat, fields: [{ name: "x", target: "row-root", attribute: "visible" }], rows: [] },
    { ...repeat, fields: [{ name: "x", target: "mark", attribute: "content" }], rows: [] },
    { ...repeat, fields: [{ name: "x", attribute: "visible" }], rows: [] },
    { ...repeat, fields: [repeat.fields[0], repeat.fields[0]], rows: [] },
    { ...repeat, rows: [{ 値段: "100" }] }, { ...repeat, rows: [{ 品名: true }] }, { ...repeat, rows: [{ 色: null }] }, { ...repeat, rows: [{ 大きさ: { size: "xl" } }] }, { ...repeat, rows: [{ 大きさ: "m" }] },
  ];
  const saved = JSON.parse(success(serializeDocument(design())));
  for (const value of invalid) {
    assert.equal(setRepeat(design(), "list", value, overrideValueIssues).type, "Failure", JSON.stringify(value));
    saved.children[0].repeat = value;
    assert.equal(parseDocument(JSON.stringify(saved)).type, "Failure", JSON.stringify(value));
  }
});

test("MCP から付け、Undo / Redo と保存・再読込で保たれ、付けた自由配置のフレームは縦並びになる", () => {
  const editor = agentEditor({ ...document(frame({ id: "list" })), components: [row] });
  const request = (method: string, input: object) => responseData(dispatchAgentRequest(editor.api, method as never, input));
  const listed = request("set_repeat", { id: "list", repeat });
  assert.deepEqual(listed.repeat, repeat);
  assert.equal(listed.layoutMode, "vertical");
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  const undone = undo(editor.history);
  assert.equal(nodeOf(undone.present.children[0], "frame").repeat, undefined);
  assert.deepEqual(redo(undone).present, editor.document);
  assert.equal(request("expand_repeat", { id: "list" }).repeat, undefined);
});

test("プロパティに、項目と行の値の欄を出す。コンポーネントがない文書では節を出さない", () => {
  const render = (value: Document, extra = {}) => renderToStaticMarkup(<Inspector {...inspectorHandlers} selected={value.children[0]} components={value.components} onRepeat={noOperation} {...extra} />);
  const markup = render(design());
  assert.deepEqual([...markup.matchAll(/aria-label="(\d行目)"/g)].map(([, label]) => label), ["1行目", "2行目", "3行目"]);
  assert.match(markup, /value="りんご"/);
  assert.match(markup, /value="見出し"/, "値のない行には定義の値を出す");
  assert.match(markup, /<option value="fill mark">印：塗り<\/option>/);
  assert.match(render(design(undefined)), /aria-label="繰り返しを外す"/);
  assert.doesNotMatch(render(document(frame())), /繰り返し/);
});
