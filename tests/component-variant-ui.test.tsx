import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { noOperation } from "./support/handlers.ts";
import { allCombinations, AssetsPanel, type AssetsPanelProps, variantMenuEntries } from "../src/pages/editor/components/organisms/AssetsPanel/AssetsPanel.tsx";
import { component, document, frame, instance, text } from "./support/factories.ts";
import type { ComponentDefinition, Document, FrameNode, TextNode } from "../src/document/types.ts";
import { variantDefinitionNode, variantUsage } from "../src/document/instances.ts";

// tone（Light / Dark）× size（Regular / Compact）。Dark × Compact は定義していない。
const card: ComponentDefinition = component({
  id: "cp_card", name: "Project card",
  node: frame({ id: "card-root", name: "Project card", style: { fill: "#f5f5f5" }, children: [text({ id: "card-title", name: "Title", content: "Quiet objects", style: { color: "#222222" } })] }),
  properties: [{ name: "tone", values: ["Light", "Dark"] }, { name: "size", values: ["Regular", "Compact"] }],
  variants: [
    { values: { tone: "Light", size: "Regular" }, overrides: {} },
    { values: { tone: "Dark", size: "Regular" }, overrides: { "card-root": { style: { fill: "#222222" } }, "card-title": { style: { color: "#ffffff" } } } },
    { values: { tone: "Light", size: "Compact" }, overrides: { "card-root": { height: 200 } } },
  ],
});
const design: Document = { ...document(instance({ id: "dark", componentRef: "cp_card", variant: { tone: "Dark", size: "Regular" } }), instance({ id: "plain", componentRef: "cp_card" })), components: [card] };

const inspectorProps = {
  onRename: noOperation, onGeometry: noOperation, onRotation: noOperation, onOpacity: noOperation, onShadows: noOperation, onBlur: noOperation, onMask: noOperation, onTextContent: noOperation,
  onTextStyle: noOperation, onTextMarkRange: noOperation, onShapeStyle: noOperation, onFrameStyle: noOperation, onFrameLayout: noOperation, onSizeConstraint: noOperation,
  onImageStyle: noOperation, onPath: noOperation, onDuplicate: noOperation, onDelete: noOperation, onReorder: noOperation, onExportFrame: noOperation, onCopyId: noOperation, isExporting: false,
  onCreateComponent: noOperation, onGoToDefinition: noOperation, onSetOverride: noOperation, onResetOverride: noOperation, onDetach: noOperation, onOpenAnimation: noOperation, onAddAnimation: noOperation,
};

test("インスタンスの「組み合わせ」の節に属性ごとの選ぶ欄を並べ、定義の無い組み合わせになる値は選べなくする", () => {
  const selected = design.children[0];
  const markup = renderToStaticMarkup(<Inspector {...inspectorProps} selected={selected} componentName="Project card"
    componentNode={variantDefinitionNode(card, { tone: "Dark", size: "Regular" })} components={[card]} componentDefinition={card} />);
  const sections = [...markup.matchAll(/<h3[^>]*id="inspector-([a-z-]+)"/g)].map(([, id]) => id);
  assert.equal(sections.indexOf("variant"), sections.indexOf("component") + 1, "組み合わせの節をコンポーネントの次に置いていません");
  assert.match(markup, /<label class="field-label-text"[^>]*>tone<\/label><select[^>]*>[^]*?<option value="Dark" selected="">Dark<\/option>/);
  // Dark のまま size を Compact にすると定義の無い組み合わせになる。
  assert.match(markup, /<option value="Compact" disabled="">Compact<\/option>/);
  assert.doesNotMatch(markup, /<option value="Light" disabled="">/);
});

test("組み合わせを持たない定義のインスタンスには「組み合わせ」の節を出さない", () => {
  const markup = renderToStaticMarkup(<Inspector {...inspectorProps} selected={instance({ componentRef: "plain" })} componentName="Plain" componentNode={frame({ id: "plain-root" })} components={[]} />);
  assert.doesNotMatch(markup, /inspector-variant"/);
});

test("上書きの欄には、インスタンスが選んだ組み合わせの差分を当てた定義の値を出す", () => {
  const dark = variantDefinitionNode(card, { tone: "Dark", size: "Regular" }) as FrameNode;
  assert.equal(dark.style.fill, "#222222");
  assert.equal((dark.children[0] as TextNode).style.color, "#ffffff");
  assert.equal(variantDefinitionNode(card, undefined), card.node);
});

test("アセットで選んだ組み合わせは、要素を選んでいないプロパティで定義の要素（ルートを含む）ごとの差分の行を並べる", () => {
  const markup = renderToStaticMarkup(<Inspector {...inspectorProps} components={[card]}
    editingVariant={{ component: card, variant: card.variants![1], components: [card], overrideActions: () => ({ onResetAll: noOperation, onReset: noOperation }) }} />);
  assert.match(markup, /組み合わせ<\/span><span class="inspector-note-title">Dark \/ Regular<\/span>/);
  const rows = [...markup.matchAll(/<span class="override-row-name" title="([^"]+)">[^<]*<\/span><span class="override-row-summary">([^<]*)</g)].map(([, name, summary]) => [name, summary]);
  assert.deepEqual(rows, [["Project card", "塗り"], ["Title", "文字色"]]);
});

const assetsProps: AssetsPanelProps = { components: [card], onPlaceInstance: noOperation, onRenameComponent: noOperation, onDuplicateComponent: noOperation, onRemoveComponent: noOperation,
  palette: [], onCreatePalette: noOperation, onImportPalette: noOperation, onRenamePalette: noOperation, onRecolorPalette: noOperation, onDuplicatePalette: noOperation, onDeletePalette: noOperation,
  spacing: [], spacingUsages: {}, onCreateSpacing: noOperation, onRenameSpacing: noOperation, onSetSpacing: noOperation, onRemoveSpacing: noOperation,
  onAddComponentProperty: noOperation, onUpdateComponentProperty: noOperation, onRemoveComponentProperty: noOperation, onAddComponentVariant: noOperation, onRemoveComponentVariant: noOperation,
  onSelectVariant: noOperation, variantUsage: (componentId, values) => variantUsage(design, componentId, values) };

test("アセットで選んだコンポーネントの下に属性と組み合わせを並べ、最初の組み合わせに「既定」の札を付ける", () => {
  const markup = renderToStaticMarkup(<AssetsPanel {...assetsProps} highlightedComponentId="cp_card" selectedVariant={{ componentId: "cp_card", values: { tone: "Dark", size: "Regular" } }} />);
  const properties = [...markup.matchAll(/class="asset-row property-row[^"]*">[^]*?>([^<]+)<\/button><span class="asset-row-value property-values">([^<]+)</g)].map(([, name, values]) => [name, values]);
  assert.deepEqual(properties, [["tone", "Light · Dark"], ["size", "Regular · Compact"]]);
  const variants = [...markup.matchAll(/class="asset-row variant-row( is-active)?"><button[^>]*>([^<]+)<\/button>(<span class="asset-tag">既定<\/span>)?/g)].map(([, active, name, tag]) => [name, Boolean(active), Boolean(tag)]);
  assert.deepEqual(variants, [["Light / Regular", false, true], ["Dark / Regular", true, false], ["Light / Compact", false, false]]);
  assert.doesNotMatch(renderToStaticMarkup(<AssetsPanel {...assetsProps} />), /variant-row/);
});

test("組み合わせを足す選択肢には定義していない組み合わせを並べ、使っている組み合わせは数を添えて消せなくする", () => {
  assert.deepEqual(allCombinations(card.properties!), [
    { tone: "Light", size: "Regular" }, { tone: "Light", size: "Compact" }, { tone: "Dark", size: "Regular" }, { tone: "Dark", size: "Compact" }]);
  // 選んでいないインスタンスは最初の組み合わせで描くので、Light / Regular も使っている。
  assert.equal(variantUsage(design, "cp_card", { tone: "Light", size: "Regular" }), 1);
  assert.equal(variantUsage(design, "cp_card", { tone: "Dark", size: "Regular" }), 1);
  assert.equal(variantUsage(design, "cp_card", { tone: "Light", size: "Compact" }), 0);
  assert.deepEqual(variantMenuEntries(2, 3, noOperation)[0], { type: "item", label: "削除", disabled: true, detail: "2 箇所で使用", onSelect: noOperation });
  assert.equal((variantMenuEntries(0, 3, noOperation)[0] as { disabled: boolean }).disabled, false);
  assert.equal((variantMenuEntries(0, 1, noOperation)[0] as { disabled: boolean }).disabled, true);
});
