import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { applyOverride } from "../src/document/overrides.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { createAgentApi } from "../src/agent/api.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { overrideTargetOf } from "../src/pages/editor/components/molecules/InstanceOverrides/index.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { commit, createHistory, undo } from "../src/document/history.ts";
import { component, document, failure, frame, instance, note, rectangle, success, text } from "./support/factories.ts";
import { detachInstance, duplicateNode, setAnnotation } from "../src/document/commands/index.ts";
import type { Document, DocumentNode, FrameNode } from "../src/document/types.ts";
import { Inspector, moreMenuEntries } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const intent = "基準未取得の静的サンプル。\n未取得値はゼロにせず「—」を表示する。";

// ボタン（入れ子のインスタンス）を持つカードのコンポーネント。
function cardDesign(card: DocumentNode): Document {
  const button = component({ id: "cp_button", name: "ボタン", node: frame({ id: "button_root", children: [text({ id: "button_label" })] }) });
  const cardDefinition = component({ id: "cp_card", name: "カード", node: frame({ id: "card_root", annotation: "カードの意図", children: [
    text({ id: "card_title", annotation: "見出しは1行に収める" }),
    instance({ id: "card_action", componentRef: "cp_button" }),
  ] }) });
  return { ...document(card), components: [button, cardDefinition] };
}

function find(node: DocumentNode, id: string): DocumentNode | undefined {
  if (node.id === id) return node;
  return node.type === "frame" ? node.children.map((child) => find(child, id)).find(Boolean) : undefined;
}

test("注記は保存して読み直しても同じで、インスタンスの上書きでは null で定義の注記を外せる", () => {
  const original = cardDesign(frame({ id: "screen", annotation: intent, children: [
    rectangle({ id: "plain" }),
    instance({ id: "card", componentRef: "cp_card", annotation: "このカードは静的サンプル", overrides: {
      card_title: { annotation: null },
      card_action: { annotation: "Add card。ホバーとフォーカス時にツールチップ。" },
    } }),
  ] }));
  const json = success(serializeDocument(original));
  const wire = JSON.parse(json);
  assert.equal(wire.children[0].annotation, intent);
  assert.equal(Object.hasOwn(wire.children[0].children[0], "annotation"), false, "注記のない要素には書かない");
  assert.deepEqual(wire.children[0].children[1].overrides.card_title, { annotation: null });
  assert.deepEqual(success(parseDocument(json)), original);

  const withEmpty = JSON.stringify({ ...wire, children: [{ ...wire.children[0], annotation: "" }] });
  assert.match(JSON.stringify(failure(parseDocument(withEmpty))), /空文字/);
  const noteJson = JSON.stringify({ version: 1, children: [{ ...JSON.parse(success(serializeDocument(document(note())))).children[0], annotation: "メモの注記" }] });
  assert.match(JSON.stringify(failure(parseDocument(noteJson))), /メモには注記を付けられません/);
});

test("インスタンスは自身の注記がなければ定義のルートの注記を使い、子の注記は上書きで付け替え・外せる", () => {
  const resolve = (card: DocumentNode) => resolveDocumentInstances(cardDesign(card)).children[0];
  const plain = resolve(instance({ id: "card", componentRef: "cp_card" }));
  assert.equal(plain.annotation, "カードの意図");
  assert.equal(find(plain, "card_title")?.annotation, "見出しは1行に収める");

  const overridden = resolve(instance({ id: "card", componentRef: "cp_card", annotation: "このカードは静的サンプル", overrides: {
    card_title: { annotation: null },
    card_action: { annotation: "Add card のボタン" },
  } }));
  assert.equal(overridden.annotation, "このカードは静的サンプル");
  assert.equal(Object.hasOwn(find(overridden, "card_title")!, "annotation"), false);
  assert.equal(find(overridden, "card_action")?.annotation, "Add card のボタン");
});

test("注記は見た目に影響せず、キャンバスに本文を出さない", () => {
  const interaction = { onNodePointerDown: () => {}, onResizePointerDown: () => {}, onNodePointerMove: () => {}, onNodePointerUp: () => {}, onImageError: () => {} };
  const render = (node: FrameNode) => renderToStaticMarkup(<CanvasNode node={node} selectedId={null} interaction={interaction} />);
  const plain = frame({ children: [text({ content: "本文" })] });
  const annotated = frame({ annotation: intent, children: [text({ content: "本文", annotation: "見出しは1行" })] });
  assert.equal(render(annotated), render(plain));
});

test("注記の付け替えは null で外し、空文字とメモへの指定を拒否する。複製・切り離しでは一緒に写る", () => {
  const original = document(rectangle({ id: "a" }), note());
  const annotated = success(setAnnotation(original, "a", intent));
  assert.equal(annotated.children[0].annotation, intent);
  assert.equal(success(setAnnotation(annotated, "a", intent)), annotated, "変わらないときは同じ文書を返す");
  assert.equal(Object.hasOwn(success(setAnnotation(annotated, "a", null)).children[0], "annotation"), false);
  assert.match(failure(setAnnotation(original, "a", "")).message, /空でない文字列/);
  assert.match(failure(setAnnotation(original, "note", "x")).message, /メモ/);
  assert.match(failure(setAnnotation(original, "missing", "x")).message, /見つかりません/);

  const duplicated = success(duplicateNode(annotated, "a"));
  assert.equal(duplicated.node.annotation, intent);
  assert.notEqual(duplicated.node.id, "a");

  const design = cardDesign(instance({ id: "card", componentRef: "cp_card", overrides: { card_title: { annotation: "上書きした注記" } } }));
  const detached = success(detachInstance(design, "card")).node;
  assert.equal(detached.annotation, "カードの意図");
  assert.ok(detached.type === "frame" && detached.children.some((child) => child.annotation === "上書きした注記"));
});

test("MCP の set_annotation で注記を付け外しし、要素の情報に出す。インスタンスの子は上書きで付け替えて戻せる", () => {
  let history = createHistory(cardDesign(frame({ id: "screen", children: [rectangle({ id: "plain" }), note(), instance({ id: "card", componentRef: "cp_card" })] })), true);
  const api = createAgentApi({ getDocument: () => history.present, getHistory: () => history, getSelectedId: () => null, apply: (next) => { history = commit(history, next); } });
  const request = (method: string, args: unknown) => dispatchAgentRequest(api, method, args);

  assert.equal(Object.hasOwn(success(api.getElement("plain")), "annotation"), false);
  assert.equal(request("set_annotation", { id: "plain", annotation: intent }).ok, true);
  assert.equal(success(api.getElement("plain")).annotation, intent);
  assert.equal(success(api.getState()).elements.find((element) => element.id === "plain")?.annotation, intent);
  assert.equal(request("set_annotation", { id: "plain", annotation: "" }).ok, false);
  assert.equal(request("set_annotation", { id: "plain" }).ok, false);
  assert.equal(request("set_annotation", { id: "note", annotation: "x" }).ok, false);
  assert.equal(request("set_annotation", { id: "plain", annotation: null }).ok, true);
  assert.equal(Object.hasOwn(success(api.getElement("plain")), "annotation"), false);
  history = undo(history);
  assert.equal(success(api.getElement("plain")).annotation, intent, "Undo で外す前に戻る");

  assert.equal(request("set_instance_override", { id: "card", childId: "card_title", override: { annotation: null } }).ok, true);
  assert.equal(request("set_instance_override", { id: "card", childId: "card_action", override: { annotation: "Add card のボタン" } }).ok, true);
  assert.equal(request("set_instance_override", { id: "card", childId: "card_action/button_label", override: { annotation: "ラベルは動詞で始める" } }).ok, true);
  assert.equal(request("set_instance_override", { id: "card", childId: "card_title", override: { annotation: "" } }).ok, false);
  const card = () => history.present.children[0].type === "frame" ? history.present.children[0].children.find((child) => child.id === "card") : undefined;
  const overrides = () => { const node = card(); return node?.type === "instance" ? node.overrides : {}; };
  assert.deepEqual(overrides(), { card_title: { annotation: null }, card_action: { annotation: "Add card のボタン" }, "card_action/button_label": { annotation: "ラベルは動詞で始める" } });
  const resolved = resolveDocumentInstances(history.present).children[0];
  assert.equal(find(resolved, "card_action")?.annotation, "Add card のボタン");
  assert.equal(find(resolved, "button_label")?.annotation, "ラベルは動詞で始める");

  assert.equal(request("reset_instance_override", { id: "card", childId: "card_title", paths: ["annotation"] }).ok, true);
  assert.equal(Object.hasOwn(overrides(), "card_title"), false);
  assert.equal(find(resolveDocumentInstances(history.present).children[0], "card_title")?.annotation, "見出しは1行に収める");
});

const noOp = () => {};
const handlers = { onRename: noOp, onGeometry: noOp, onRotation: noOp, onOpacity: noOp, onShadows: noOp, onBlur: noOp, onMask: noOp,
  onTextContent: noOp, onTextStyle: noOp, onTextMarkRange: noOp, onShapeStyle: noOp, onFrameStyle: noOp, onFrameLayout: noOp,
  onSizeConstraint: noOp, onImageStyle: noOp, onPath: noOp, onDuplicate: noOp, onDelete: noOp, onReorder: noOp, onExportFrame: noOp,
  onCopyId: noOp, onOpenAnimation: noOp, onAddAnimation: noOp, isExporting: false, onCreateComponent: noOp, onGoToDefinition: noOp, onSetOverride: noOp, onResetOverride: noOp, onDetach: noOp,
  onAnnotation: noOp };

// 節の見出しを、プロパティに並ぶ順に返す。
const sectionTitles = (markup: string) => [...markup.matchAll(/<section class="inspector-section" aria-labelledby="[^"]+">.*?<(?:h2|h3|span)[^>]*>([^<]+)</g)].map(([, title]) => title);

test("プロパティは注記のある要素だけ、見出しの直下に注記の節を出して本文を複数行で見せる", () => {
  const annotated = renderToStaticMarkup(<Inspector {...handlers} selected={rectangle({ annotation: intent })} />);
  const titles = sectionTitles(annotated);
  assert.deepEqual(titles.slice(0, 2), ["注記", "位置とサイズ"]);
  assert.ok(annotated.includes(`<textarea id="node-annotation" class="content-editor" aria-label="注記" placeholder="デザインの意図や実装の注意">${intent}</textarea>`));
  assert.ok(annotated.includes('aria-label="注記を外す"'));

  assert.ok(!sectionTitles(renderToStaticMarkup(<Inspector {...handlers} selected={rectangle()} />)).includes("注記"));
  assert.ok(!sectionTitles(renderToStaticMarkup(<Inspector {...handlers} selected={rectangle({ annotation: intent })} selectedCount={2} />)).includes("注記"), "複数選択では出さない");
});

test("「⋯」メニューの「注記を付ける」は名前の変更の次に置き、メモと複数選択では押せない", () => {
  const annotated: string[] = [];
  const actions = { rename: noOp, duplicate: noOp, remove: noOp, reorder: noOp, createComponent: noOp, exportFrame: noOp, copyId: noOp, annotate: () => annotated.push("open") };
  const items = (node: DocumentNode, count = 1) => moreMenuEntries(node, count, false, actions).flatMap((entry) => entry.type === "item" ? [entry] : []);
  const labels = items(rectangle()).map((item) => item.label);
  assert.equal(labels[labels.indexOf("名前を変更") + 1], "注記を付ける");
  const item = items(rectangle()).find((entry) => entry.label === "注記を付ける")!;
  assert.equal(item.disabled, false);
  item.onSelect();
  assert.deepEqual(annotated, ["open"]);
  assert.equal(items(note()).find((entry) => entry.label === "注記を付ける")?.disabled, true);
  assert.equal(items(rectangle(), 2).find((entry) => entry.label === "注記を付ける")?.disabled, true);
});

test("インスタンスの上書きの状態は、注記を見出しの直下に出し、上書きした注記だけ戻すを置く", () => {
  const design = cardDesign(instance({ id: "card", componentRef: "cp_card" }));
  const definition = design.components.find((item) => item.id === "cp_card")!.node;
  const target = overrideTargetOf(definition, design.components, "card_title");
  if (!target) assert.fail("上書きの対象がありません");
  // 上書きの状態のプロパティ。定義の要素に上書きを重ねた値を欄に出す。
  const render = (override = {}) => renderToStaticMarkup(<Inspector {...handlers} onAnnotation={noOp} selected={design.children[0]} componentNode={definition} components={design.components}
    override={{ instanceName: "Card", node: applyOverride(applyOverride(target.node, target.inner), override), override, inAutoLayout: target.inAutoLayout, onBack: noOp, onResetAll: noOp, onReset: noOp }} />);

  const inherited = render();
  assert.equal(sectionTitles(inherited)[0], "注記");
  assert.ok(inherited.includes(">見出しは1行に収める</textarea>"), "上書きしていなければ定義の注記を出す");
  assert.ok(!inherited.includes('aria-label="注記の上書きを戻す"'));

  const removed = render({ annotation: null });
  assert.ok(removed.includes("></textarea>"), "null の上書きは空で出す");
  assert.ok(removed.includes('aria-label="注記の上書きを戻す"'));
});
