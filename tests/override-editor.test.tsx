import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { applyOverride } from "../src/document/overrides.ts";
import { createAgentApi } from "../src/agent/api.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { instanceChildGeometry } from "../src/document/geometry.ts";
import { overrideTargetOf } from "../src/pages/editor/components/molecules/InstanceOverrides/InstanceOverrides.tsx";
import { overrideValueIssues } from "../src/persistence/format.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { commit, createHistory, redo, undo } from "../src/document/history.ts";
import { component, document, ellipse, frame, icon, image, instance, path, rectangle, success, text } from "./support/factories.ts";
import type { Document, DocumentNode, InstanceOverride } from "../src/document/types.ts";
import { editComponentVariantOverride, editInstanceOverride, findNode, resetInstanceOverride, setFrameLayout, setFrameStyle, setIcon, setImageStyle, setNodeStyle, setPath, setRotation, setShadows, setTextContent, setTextStyle } from "../src/document/commands/index.ts";
import { Inspector, type OverrideEditing } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";

const noOp = () => {};
const handlers = { onRename: noOp, onGeometry: noOp, onRotation: noOp, onOpacity: noOp, onShadows: noOp, onBlur: noOp, onMask: noOp,
  onTextContent: noOp, onTextStyle: noOp, onTextMarkRange: noOp, onShapeStyle: noOp, onFrameStyle: noOp, onFrameLayout: noOp,
  onSizeConstraint: noOp, onImageStyle: noOp, onPath: noOp, onDuplicate: noOp, onDelete: noOp, onReorder: noOp, onExportFrame: noOp,
  onCopyId: noOp, onOpenAnimation: noOp, onAddAnimation: noOp, isExporting: false, onCreateComponent: noOp, onGoToDefinition: noOp, onSetOverride: noOp, onDetach: noOp };

const card = component({ id: "cp", node: frame({ id: "root", name: "Card", width: 300, height: 200, children: [
  rectangle({ id: "cover", name: "Cover", x: 24, y: 24, width: 252, height: 100 }),
  text({ id: "title", name: "Title", x: 24, y: 140, width: 252, height: 32, content: "Quiet objects", style: { fontSize: 22, color: "#222222" } }),
] }) });

function design(overrides: Record<string, InstanceOverride> = {}): Document {
  return { ...document(instance({ id: "first", componentRef: "cp", x: 0, y: 0, width: 300, height: 200 }),
    instance({ id: "second", name: "Project card", componentRef: "cp", x: 400, y: 50, width: 300, height: 200, overrides })), components: [card] };
}

// 上書きの状態のプロパティ。定義の要素に上書きを重ねた値を欄に出す（画面の index.tsx と同じ組み立て）。
function renderOverride(key: string, override?: InstanceOverride) {
  const target = overrideTargetOf(card.node, [card], key)!;
  const editing: OverrideEditing = { instanceName: "Project card", node: applyOverride(applyOverride(target.node, target.inner), override), override,
    inAutoLayout: target.inAutoLayout, onBack: noOp, onResetAll: noOp, onReset: noOp };
  const selected = design(override ? { [key]: override } : {}).children[1];
  return renderToStaticMarkup(<Inspector {...handlers} onAnnotation={noOp} selected={selected} componentName="Card" componentNode={card.node} components={[card]} override={editing} />);
}

const sectionTitles = (markup: string) => [...markup.matchAll(/<h3 id="inspector-[a-z]+" class="section-header-title">([^<]+)<\/h3>/g)].map(([, title]) => title);

test("上書きの状態は、ふだんのプロパティと同じ節と並びで、上書きできないマスクの節は出さない", () => {
  // 注記は、定義に注記がなくても上書きできるよう、見出しの直下に常に出す。
  assert.deepEqual(sectionTitles(renderOverride("title")), ["注記", "位置とサイズ", "テキスト", "文字色", "効果", "アニメーション"]);
  assert.deepEqual(sectionTitles(renderOverride("cover")), ["注記", "位置とサイズ", "塗り", "線", "角丸", "効果", "アニメーション"]);
});

test("見出しは、インスタンスへ戻る行・種類と要素の名前・要素の上書きをすべて戻す操作にする", () => {
  const markup = renderOverride("title", { content: "Everyday forms" });
  assert.match(markup, /class="override-heading-back"><svg[^]*?<span>Project card<\/span><\/button>/);
  assert.match(markup, /テキストの上書き<\/span><span class="override-heading-node">Title<\/span>/);
  assert.match(markup, /aria-label="Titleの上書きをすべて戻す"/);
  assert.doesNotMatch(markup, /<button disabled=""[^>]*aria-label="Titleの上書きをすべて戻す"/);
  assert.match(renderOverride("title"), /<button disabled=""[^>]*aria-label="Titleの上書きをすべて戻す"/, "上書きがなければ押せない");
  assert.doesNotMatch(markup, /aria-label="要素の操作"/, "ふだんの見出しの操作は出さない");
});

test("上書きした属性は濃く出して右に戻すを置き、上書きしていない属性は定義の値を薄く出す", () => {
  const markup = renderOverride("title", { content: "Everyday forms" });
  assert.match(markup, /<div class="override-field is-overridden"><div class="override-control"><textarea[^>]*>Everyday forms<\/textarea>[^]*?aria-label="文言の上書きを戻す"/);
  assert.match(markup, /<div class="override-field is-definition">[^]*?value="22"/);
  assert.equal(markup.match(/aria-label="[^"]*の上書きを戻す"/g)?.length, 1, "上書きした属性にだけ戻すを置く");
});

test("入れ子のインスタンスから受けた値を、定義の値として出す", () => {
  const target = overrideTargetOf(card.node, [card], "title")!;
  const node = applyOverride(applyOverride(target.node, { style: { fontSize: 30 } }), undefined);
  assert.equal(node.type === "text" ? node.style.fontSize : null, 30);
});

test("影やアニメーションのように並びを丸ごと上書きした節は、節の見出しの右端に戻すを置く", () => {
  const markup = renderOverride("cover", { shadows: [{ kind: "outer", color: "#00000029", offsetX: 0, offsetY: 8, blur: 24, spread: 0 }] });
  assert.match(markup, /<h3 id="inspector-effects" class="section-header-title">効果<\/h3><button type="button" class="icon-button section-header-action" aria-label="効果の上書きを戻す"/);
  assert.doesNotMatch(renderOverride("cover"), /効果の上書きを戻す/);
});

// 要素の種類ごとに、ふだんのプロパティの編集コマンドで上書きし、属性ごとに戻せることを確かめる。
const kinds: { name: string; node: DocumentNode; edit(document: Document, id: string): ReturnType<typeof setRotation>; read(node: DocumentNode): unknown; path: string }[] = [
  { name: "フレーム", node: frame({ id: "target", name: "Target" }), edit: (doc, id) => setFrameLayout(doc, id, { layoutMode: "horizontal" }),
    read: (node) => node.type === "frame" ? node.layoutMode : null, path: "layoutMode" },
  { name: "矩形", node: rectangle({ id: "target", name: "Target" }), edit: (doc, id) => setNodeStyle(doc, id, { fill: "#ff0000" }),
    read: (node) => node.type === "rectangle" ? node.style.fill : null, path: "style.fill" },
  { name: "楕円", node: ellipse({ id: "target", name: "Target" }), edit: (doc, id) => setShadows(doc, id, [{ kind: "outer", color: "#000000", offsetX: 0, offsetY: 4, blur: 8, spread: 0 }]),
    read: (node) => node.shadows.length, path: "shadows" },
  { name: "パス", node: path({ id: "target", name: "Target" }), edit: (doc, id) => setPath(doc, id, { fillRule: "evenodd" }),
    read: (node) => node.type === "path" ? node.fillRule : null, path: "fillRule" },
  { name: "テキスト", node: text({ id: "target", name: "Target", content: "A" }), edit: (doc, id) => setTextStyle(doc, id, { fontSize: 40 }),
    read: (node) => node.type === "text" ? node.style.fontSize : null, path: "style.fontSize" },
  { name: "画像", node: image({ id: "target", name: "Target" }), edit: (doc, id) => setImageStyle(doc, id, { fit: "contain" }),
    read: (node) => node.type === "image" ? node.style.fit : null, path: "style.fit" },
  { name: "アイコン", node: icon({ id: "target", name: "Target", icon: "arrow-right" }), edit: (doc, id) => setIcon(doc, id, { icon: "heart" }),
    read: (node) => node.type === "icon" ? node.icon : null, path: "icon" },
  { name: "回転（共通の属性）", node: rectangle({ id: "target", name: "Target" }), edit: (doc, id) => setRotation(doc, id, 30),
    read: (node) => node.rotation, path: "rotation" },
];

for (const kind of kinds) {
  test(`${kind.name}：ふだんの編集で上書きし、属性ごとに戻せる`, () => {
    const definition = component({ id: "def", node: frame({ id: "defRoot", children: [kind.node] }) });
    const start: Document = { ...document(instance({ id: "use", componentRef: "def" })), components: [definition] };
    const before = kind.read(kind.node);
    const edited = success(editInstanceOverride(start, "use", "target", kind.node, kind.edit, overrideValueIssues));
    const use = findNode(edited, "use");
    assert.ok(use?.type === "instance" && use.overrides.target, "上書きを足す");
    assert.ok(Object.keys(use.overrides.target).every((key) => key === kind.path.split(".")[0]), `変えた属性だけを差分にする: ${JSON.stringify(use.overrides.target)}`);
    const resolved = resolveDocumentInstances(edited).children[0];
    const child = resolved.type === "frame" ? resolved.children[0] : resolved;
    assert.notDeepEqual(kind.read(child), before, "インスタンスの描画に上書きが効く");
    assert.deepEqual(kind.read(findNode({ ...edited, children: [definition.node] }, "target")!), before, "定義は変えない");
    const reset = success(resetInstanceOverride(edited, "use", "target", overrideValueIssues, [kind.path]));
    const after = findNode(reset, "use");
    assert.deepEqual(after?.type === "instance" ? after.overrides : null, {}, "戻すと上書きを外す");
  });
}

test("上書きの変更と戻すは、1回ずつ Undo / Redo で戻せる", () => {
  const start = design();
  const title = card.node.type === "frame" ? card.node.children[1] : card.node;
  let history = createHistory(start);
  const edited = success(editInstanceOverride(history.present, "second", "title", title, (doc, id) => setTextContent(doc, id, "Everyday forms"), overrideValueIssues));
  history = commit(history, edited);
  const reset = success(resetInstanceOverride(history.present, "second", "title", overrideValueIssues, ["content"]));
  history = commit(history, reset);
  const overridesOf = (doc: Document) => { const node = findNode(doc, "second"); return node?.type === "instance" ? node.overrides : null; };
  assert.deepEqual(overridesOf(history.present), {});
  history = undo(history);
  assert.deepEqual(overridesOf(history.present), { title: { content: "Everyday forms" } });
  history = undo(history);
  assert.deepEqual(overridesOf(history.present), {});
  history = redo(history);
  assert.deepEqual(overridesOf(history.present), { title: { content: "Everyday forms" } });
});

test("何も変えない編集は上書きを足さず、上書きで表せない変更は失敗にする", () => {
  const start = design();
  const title = card.node.type === "frame" ? card.node.children[1] : card.node;
  assert.equal(success(editInstanceOverride(start, "second", "title", title, (doc, id) => setTextStyle(doc, id, { fontSize: 22 }), overrideValueIssues)), start);
  const removeName = (doc: Document, id: string) => setTextContent({ ...doc, children: doc.children.map((node) => node.id === id ? { ...node, name: undefined as unknown as string } : node) }, id, "x");
  assert.equal(editInstanceOverride(start, "second", "title", title, removeName, overrideValueIssues).type, "Failure");
});

test("組み合わせの差分も、ふだんの編集コマンドで定義のルートを含めて設定できる", () => {
  const variantCard = { ...card, properties: [{ name: "tone", values: ["Light", "Dark"] }],
    variants: [{ values: { tone: "Light" }, overrides: {} }, { values: { tone: "Dark" }, overrides: {} }] };
  const start: Document = { ...design(), components: [variantCard] };
  const edited = success(editComponentVariantOverride(start, "cp", { tone: "Dark" }, "root", card.node, (doc, id) => setFrameStyle(doc, id, { fill: "#222222" }), overrideValueIssues));
  assert.deepEqual(edited.components[0].variants?.[1].overrides, { root: { style: { fill: "#222222" } } });
});

test("属性のパスを指定して上書きを外すと、ほかの属性の上書きは残る（MCP の paths）", () => {
  let current = design({ title: { content: "Everyday forms", style: { color: "#ff0000" } } });
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; } });
  assert.equal(dispatchAgentRequest(api, "reset_instance_override", { id: "second", childId: "title", paths: ["style.color"] }).ok, true);
  const second = current.children[1];
  assert.deepEqual(second.type === "instance" ? second.overrides : undefined, { title: { content: "Everyday forms" } });
  assert.equal(dispatchAgentRequest(api, "reset_instance_override", { id: "second", childId: "title", paths: ["style.fontSize"] }).ok, false);
});

test("インスタンスの中の要素の範囲を、そのインスタンスの中から探す（同じ定義の別のインスタンスと混ぜない）", () => {
  const resolved = resolveDocumentLayout(resolveDocumentInstances(design()));
  assert.deepEqual(instanceChildGeometry(resolved, "second", "title"), { x: 424, y: 190, width: 252, height: 32 });
  assert.deepEqual(instanceChildGeometry(resolved, "first", "title"), { x: 24, y: 140, width: 252, height: 32 });
  assert.equal(instanceChildGeometry(resolved, "second", "missing"), null);
});
