import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { createAgentApi } from "../src/agent/api.ts";
import { createHistory } from "../src/document/history.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { VariableBinding } from "../src/pages/editor/components/molecules/VariableBinding/VariableBinding.tsx";
import { addVariable, bindVariable, duplicateVariable, removeTheme, removeVariable, renameTheme, setFontVariable, setInstanceOverride, setNodeStyle, setNumberVariable, setNumberVariableTheme, setTextStyle } from "../src/document/commands/index.ts";
import { AssetsPanel, type AssetsPanelProps } from "../src/pages/editor/components/organisms/AssetsPanel/AssetsPanel.tsx";
import { component, document, failure, frame, instance, rectangle, success, text } from "./support/factories.ts";
import type { Document, TextNode, Variable } from "../src/document/types.ts";
import { overrideValueIssues, parseDocument, serializeDocument } from "../src/persistence/format.ts";

const radius: Variable = { id: "vr_radius", name: "Radius / Card", type: "number", value: 12, themes: { Dark: 4 } };
const title: Variable = { id: "vr_title", name: "Text / Title", type: "number", value: 22 };
const heading: Variable = { id: "vr_heading", name: "Heading", type: "font", family: "serif", weight: 600 };

function design(): Document {
  return {
    ...document(
      frame({ id: "light", children: [rectangle({ id: "card", variableRefs: { cornerRadius: "vr_radius" }, style: { stroke: { color: "#000000", width: 1 } } })] }),
      frame({ id: "dark", theme: "Dark", children: [rectangle({ id: "dark-card", variableRefs: { cornerRadius: "vr_radius" } })] }),
      text({ id: "title", variableRefs: { fontSize: "vr_title", font: "vr_heading" } }),
    ),
    themes: ["Light", "Dark"], variables: [radius, title, heading],
  };
}

const find = (document: Document, id: string) => {
  let found: unknown;
  const visit = (nodes: Document["children"]) => nodes.forEach((node) => { if (node.id === id) found = node; if (node.type === "frame") visit(node.children); });
  visit(document.children);
  return found as Document["children"][number];
};

test("変数と参照を保存して読み直せ、参照のない要素と空の一覧は省く", () => {
  const saved = success(serializeDocument(design()));
  const wire = JSON.parse(saved);
  assert.deepEqual(wire.variables, [radius, title, heading]);
  assert.deepEqual(wire.children[0].children[0].variableRefs, { cornerRadius: "vr_radius" });
  assert.equal("variableRefs" in wire.children[0], false);
  assert.deepEqual(success(parseDocument(saved)), design());
  assert.equal("variables" in JSON.parse(success(serializeDocument(document()))), false);
});

test("参照は種類に合う属性から、ある変数を、合う種類で指す。テーマとフォントと文字サイズの値も確かめる", () => {
  const invalid = (patch: (document: Document) => Document) => JSON.stringify(failure(serializeDocument(patch(design()))));
  assert.match(invalid((d) => ({ ...d, variables: [title, heading] })), /変数が見つかりません: vr_radius/);
  assert.match(invalid((d) => ({ ...d, children: [text({ id: "t", variableRefs: { cornerRadius: "vr_radius" } })] })), /text は cornerRadius に変数を参照できません/);
  assert.match(invalid((d) => ({ ...d, children: [text({ id: "t", variableRefs: { font: "vr_title" } })] })), /フォントの変数を参照してください/);
  assert.match(invalid((d) => ({ ...d, variables: [{ ...radius, themes: { Sepia: 1 } }, title, heading] })), /テーマが見つかりません: Sepia/);
  assert.match(invalid((d) => ({ ...d, variables: [radius, title, { ...heading, family: "Nope" }] })), /書体が見つかりません: Nope/);
  assert.match(invalid((d) => ({ ...d, variables: [radius, { ...title, value: 0 }, heading] })), /正の値の変数/);
});

test("描画では、フレームのテーマでの変数の値に置き換える。フォントの変数は書体と太さを一組で当てる", () => {
  const resolved = resolveDocumentLayout(design());
  const radii = (id: string) => { const node = find(resolved, id); return node.type === "rectangle" ? node.style.cornerRadii.topLeft : undefined; };
  assert.equal(radii("card"), 12);
  assert.equal(radii("dark-card"), 4);
  const label = find(resolved, "title") as TextNode;
  assert.deepEqual([label.style.fontSize, label.style.fontFamily, label.style.fontWeight], [22, "serif", 600]);
});

test("変数を足し・名前を変え・値を変え・複製し、参照する要素の格納する値を既定のテーマの値にそろえる", () => {
  const added = success(addVariable(document(rectangle({ id: "box" })), { type: "number", value: 8 }));
  assert.deepEqual([added.variable.name, added.variable.type === "number" && added.variable.value], ["数値 1", 8]);
  assert.equal(success(addVariable(added.document, { type: "font" })).variable.name, "フォント 1");
  const bound = success(bindVariable(added.document, "box", "cornerRadius", added.variable.id));
  const box = () => bound.children[0];
  assert.equal(box().type === "rectangle" && box().style.cornerRadii.topLeft, 8, "参照したら格納する値もそろえる");
  const changed = success(setNumberVariable(bound, added.variable.id, 16));
  assert.equal(changed.children[0].type === "rectangle" && changed.children[0].style.cornerRadii.bottomRight, 16);
  assert.equal(success(duplicateVariable(changed, added.variable.id)).variable.name, "数値 1 のコピー");
  assert.equal(setNumberVariable(design(), "vr_heading", 1).type, "Failure");
  assert.match(failure(setNumberVariable(design(), "vr_title", 0)).message, /0 にできません/);
  assert.equal(success(setFontVariable(design(), "vr_heading", { weight: 700 })).variables?.[2].type === "font" && success(setFontVariable(design(), "vr_heading", { weight: 700 })).variables?.[2].weight, 700);
  const themed = success(setNumberVariableTheme(design(), "vr_radius", "Dark", null));
  assert.equal(themed.variables?.[0].type === "number" && themed.variables[0].themes, undefined);
});

test("変数を外すと参照していた属性は今の値で固定し、参照を外すときも今の値を残す", () => {
  const removed = success(removeVariable(design(), "vr_radius"));
  const card = find(removed, "card");
  assert.deepEqual([card.variableRefs, card.type === "rectangle" && card.style.cornerRadii.topLeft], [undefined, 12]);
  const unbound = success(bindVariable(design(), "title", "font", null));
  assert.deepEqual(find(unbound, "title").variableRefs, { fontSize: "vr_title" });
  assert.match(failure(bindVariable(design(), "title", "cornerRadius", "vr_radius")).message, /参照できません/);
  assert.match(failure(bindVariable(design(), "card", "strokeWidth", "vr_heading")).message, /数値の変数/);
});

test("参照している属性を直接変えたり、インスタンスで上書きしたりすると、その参照を外す", () => {
  const sized = success(setTextStyle(design(), "title", { fontSize: 30 }));
  assert.deepEqual(find(sized, "title").variableRefs, { font: "vr_heading" });
  const colored = success(setNodeStyle(design(), "card", { stroke: { color: "#ff0000", width: 1 } }));
  assert.deepEqual(find(colored, "card").variableRefs, { cornerRadius: "vr_radius" }, "線の色だけを変えても太さの参照は残す");
  const rounded = success(setNodeStyle(design(), "card", { cornerRadii: { topLeft: 5, topRight: 5, bottomRight: 5, bottomLeft: 5 } }));
  assert.equal(find(rounded, "card").variableRefs, undefined);

  const withComponent: Document = { ...document(instance({ id: "use", componentRef: "cp" })), variables: [title, heading],
    components: [component({ id: "cp", node: frame({ id: "root", children: [text({ id: "label", variableRefs: { fontSize: "vr_title" } })] }) })] };
  const overridden = success(setInstanceOverride(withComponent, "use", "label", { style: { fontSize: 40 } }, overrideValueIssues));
  const [use] = resolveDocumentLayout(resolveDocumentInstances(overridden)).children;
  const label = use.type === "frame" ? use.children[0] as TextNode : undefined;
  assert.equal(label?.style.fontSize, 40);
});

test("テーマの名前を変えたり外したりすると、数値の変数のテーマごとの値も付け替える", () => {
  const renamed = success(renameTheme(design(), "Dark", "Night"));
  assert.deepEqual(renamed.variables?.[0].type === "number" && renamed.variables[0].themes, { Night: 4 });
  const promoted = success(removeTheme(design(), "Light"));
  assert.deepEqual(promoted.variables?.[0].type === "number" && [promoted.variables[0].value, promoted.variables[0].themes], [4, undefined]);
  const card = find(promoted, "card");
  assert.equal(card.type === "rectangle" && card.style.cornerRadii.topLeft, 4, "既定のテーマが変わったら格納する値もそろえる");
});

test("MCP で変数を一覧・追加・変更・削除し、要素から参照する", () => {
  let current = document(rectangle({ id: "box" }));
  current = { ...current, themes: ["Light", "Dark"] };
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; } });
  const added = dispatchAgentRequest(api, "add_variable", { type: "number", name: "Radius", value: 6 });
  assert.equal(added.ok, true);
  const updated = dispatchAgentRequest(api, "update_variable", { id: added.data.id, value: 10, themes: { Dark: 2 } });
  assert.deepEqual([updated.data.value, updated.data.themes], [10, { Dark: 2 }]);
  const bound = dispatchAgentRequest(api, "bind_variable", { id: "box", target: "cornerRadius", variableId: added.data.id });
  assert.deepEqual([bound.data.variableRefs, bound.data.style.cornerRadii.topLeft], [{ cornerRadius: added.data.id }, 10]);
  assert.equal(dispatchAgentRequest(api, "bind_variable", { id: "box", target: "fontSize", variableId: added.data.id }).ok, false);
  assert.equal(dispatchAgentRequest(api, "list_variables", {}).data.variables.length, 1);
  assert.equal(dispatchAgentRequest(api, "update_variable", { id: added.data.id, themes: { Sepia: 1 } }).ok, false);
  assert.equal(dispatchAgentRequest(api, "remove_variable", { id: added.data.id }).ok, true);
  assert.deepEqual([current.variables, current.children[0].variableRefs], [undefined, undefined]);
});

test("参照している欄は値の代わりに変数の札を出し、参照していない欄には選択肢を開くボタンを重ねる", () => {
  const noop = () => {};
  const bound = renderToStaticMarkup(<VariableBinding label="角丸" type="number" variables={[radius, heading]} boundId="vr_radius" onBind={noop}><input /></VariableBinding>);
  assert.match(bound, /class="field variable-field"><span class="field-label-text">角丸<\/span>/);
  assert.match(bound, /class="variable-chip"[^>]*>.*?<span class="variable-chip-name">Radius \/ Card<\/span>/);
  assert.doesNotMatch(bound, /<input/);
  const unbound = renderToStaticMarkup(<VariableBinding label="角丸" type="number" variables={[radius]} onBind={noop}><input /></VariableBinding>);
  assert.match(unbound, /<div class="variable-binding"><input\/>.*aria-label="角丸に変数を使う"/);
  assert.equal(renderToStaticMarkup(<VariableBinding label="角丸" type="number" variables={[heading]} onBind={noop}><input /></VariableBinding>), "<input/>", "合う変数がなければ入力欄だけ");
});

test("アセットの余白の後ろに、数値とフォントの変数の節を分けて並べる", () => {
  const noop = () => {};
  const props: AssetsPanelProps = { components: [], onPlaceInstance: noop, onRenameComponent: noop, onDuplicateComponent: noop, onRemoveComponent: noop,
    palette: [], onCreatePalette: noop, onImportPalette: noop, onRenamePalette: noop, onRecolorPalette: noop, onDuplicatePalette: noop, onDeletePalette: noop,
    spacing: [], spacingUsages: {}, onCreateSpacing: noop, onRenameSpacing: noop, onSetSpacing: noop, onRemoveSpacing: noop, variables: [radius, title, heading] };
  const markup = renderToStaticMarkup(<AssetsPanel {...props} />);
  assert.deepEqual([...markup.matchAll(/<section class="asset-section" aria-label="([^"]+)"/g)].map(([, label]) => label).slice(-3), ["余白", "数値", "フォント"]);
  assert.match(markup, /Radius \/ Card<\/button><span class="asset-row-value">12<\/span>/);
  assert.match(markup, /Heading<\/button><span class="asset-row-value">セリフ 600<\/span>/);
});
