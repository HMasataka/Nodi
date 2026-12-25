import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { CanvasNodes } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { detachPaletteReferences } from "../src/document/colorRef.ts";
import { duplicateComponent } from "../src/document/commands/index.ts";
import { fontFamilyUsage } from "../src/document/fonts.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { component, document, failure, frame, instance, paletteColor, success, text } from "./support/factories.ts";
import type { ComponentDefinition, Document, FrameNode, TextNode } from "../src/document/types.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const interaction = { onNodePointerDown() {}, onResizePointerDown() {}, onNodePointerMove() {}, onNodePointerUp() {}, onImageError() {} };

// dock / inactive を既定のツリーにしたタブ。ほかの組み合わせは差分で持つ。
const tab: ComponentDefinition = component({
  id: "cp_tab", name: "Tab",
  node: frame({ id: "tab-root", width: 88, height: 30, style: { fill: "#eeeeee" }, children: [text({ id: "tab-label", name: "Label", content: "Tab", style: { color: "#555555", fontSize: 13, fontWeight: 600 } })] }),
  properties: [{ name: "variant", values: ["dock", "segment"] }, { name: "state", values: ["inactive", "active"] }],
  variants: [
    { values: { variant: "dock", state: "inactive" }, overrides: {} },
    { values: { variant: "dock", state: "active" }, overrides: { "tab-root": { style: { fill: "#2563eb" } }, "tab-label": { style: { color: "#ffffff", fontWeight: 700 } } } },
    { values: { variant: "segment", state: "inactive" }, overrides: { "tab-root": { height: 24 }, "tab-label": { style: { fontSize: 10 } } } },
    { values: { variant: "segment", state: "active" }, overrides: { "tab-root": { height: 24, style: { fill: "#2563eb" } }, "tab-label": { style: { color: "#ffffff", fontSize: 10 } } } },
  ],
});

function design(variant?: Record<string, string>, overrides = {}): Document {
  return { ...document(instance({ id: "tab", componentRef: "cp_tab", width: 88, height: 30, overrides, ...(variant ? { variant } : {}) })), components: [tab] };
}

function resolved(doc: Document): { root: FrameNode; label: TextNode } {
  const root = resolveDocumentInstances(doc).children[0] as FrameNode;
  return { root, label: root.children[0] as TextNode };
}

test("選んだ組み合わせの差分で描き、編集画面と PNG で同じ色になる", async () => {
  const active = design({ variant: "dock", state: "active" });
  const { root, label } = resolved(active);
  assert.equal(root.style.fill, "#2563eb");
  assert.equal(label.style.color, "#ffffff");
  assert.equal(label.style.fontWeight, 700);
  assert.equal(root.id, "tab");

  const markup = renderToStaticMarkup(<CanvasNodes nodes={resolveDocumentInstances(active).children} selectedId={null} interaction={interaction} />);
  assert.match(markup, /#2563eb/i);

  const fills: string[] = [];
  const ctx = new Proxy({ measureText: (value: string) => ({ width: value.length * 8 }), letterSpacing: "0px" } as Record<string | symbol, unknown>, {
    get: (target, key) => key in target ? target[key] : () => ({ addColorStop() {} }),
    set: (target, key, value) => { if (key === "fillStyle") fills.push(String(value).toLowerCase()); target[key] = value; return true; },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"], { type: "image/png" })) };
  const environment = { createCanvas: () => canvas as unknown as HTMLCanvasElement, loadImage: async () => ({ naturalWidth: 1, naturalHeight: 1 }) as HTMLImageElement };
  success(await renderSingleFramePng(frame({ id: "screen", width: 200, height: 100, children: active.children }), environment, { components: active.components }));
  assert.ok(fills.some((fill) => fill.includes("2563eb") || fill.includes("37, 99, 235")));
  assert.ok(!fills.some((fill) => fill.includes("eeeeee") || fill.includes("238, 238, 238")));
});

test("組み合わせを省くと最初の組み合わせで描き、インスタンスの上書きは組み合わせより優先して切り換えても残る", () => {
  assert.equal(resolved(design()).root.style.fill, "#eeeeee");
  const overrides = { "tab-label": { content: "Demod", style: { color: "#ff0000" } } };
  for (const variant of [{ variant: "dock", state: "active" }, { variant: "segment", state: "inactive" }]) {
    const { label } = resolved(design(variant, overrides));
    assert.equal(label.content, "Demod");
    assert.equal(label.style.color, "#ff0000");
  }
  assert.equal(resolved(design({ variant: "segment", state: "inactive" }, overrides)).label.style.fontSize, 10);
  assert.equal(resolved(design({ variant: "dock", state: "active" }, overrides)).label.style.fontWeight, 700);
});

test("属性・組み合わせ・インスタンスの組み合わせを保存・読み込みで往復し、空の差分は省く", () => {
  const doc = design({ variant: "segment", state: "active" }, { "tab-label": { content: "Laser" } });
  const json = success(serializeDocument(doc));
  const wire = JSON.parse(json);
  assert.deepEqual(wire.components[0].properties, tab.properties);
  assert.equal(Object.hasOwn(wire.components[0].variants[0], "overrides"), false);
  assert.deepEqual(wire.children[0].variant, { variant: "segment", state: "active" });
  assert.deepEqual(success(parseDocument(json)), doc);

  const plain = { ...document(instance({ id: "button", componentRef: "cp1" })), components: [component()] };
  const plainWire = JSON.parse(success(serializeDocument(plain)));
  assert.equal(Object.hasOwn(plainWire.components[0], "variants"), false);
  assert.equal(Object.hasOwn(plainWire.children[0], "variant"), false);
  assert.deepEqual(success(parseDocument(JSON.stringify(plainWire))), plain);
});

test("定義に無い組み合わせ・不正な属性と組み合わせ・差分の不正なキーは保存・読み込みで拒否する", () => {
  const wire = JSON.parse(success(serializeDocument(design())));
  const variants = wire.components[0].variants;
  const broken: [unknown, RegExp][] = [
    [{ ...wire, children: [{ ...wire.children[0], variant: { variant: "segment", state: "disabled" } }] }, /組み合わせが見つかりません/],
    [{ ...wire, children: [{ ...wire.children[0], variant: { variant: "dock" } }] }, /組み合わせが見つかりません/],
    [{ ...wire, components: [{ ...wire.components[0], properties: undefined, variants: undefined }], children: [{ ...wire.children[0], variant: { variant: "dock", state: "active" } }] }, /組み合わせを持たないコンポーネント/],
    [{ ...wire, components: [{ ...wire.components[0], variants: undefined }] }, /属性と組み合わせは一緒に/],
    [{ ...wire, components: [{ ...wire.components[0], properties: [{ name: "state", values: ["a"] }, { name: "state", values: ["b"] }] }] }, /属性名が重複/],
    [{ ...wire, components: [{ ...wire.components[0], properties: [{ name: "state", values: ["a", "a"] }] }] }, /属性の値が重複/],
    [{ ...wire, components: [{ ...wire.components[0], variants: [...variants, { values: { variant: "dock", state: "active" } }] }] }, /組み合わせが重複/],
    [{ ...wire, components: [{ ...wire.components[0], variants: [{ values: { variant: "dock" } }] }] }, /属性の値を指定してください: state/],
    [{ ...wire, components: [{ ...wire.components[0], variants: [{ values: { variant: "dock", state: "inactive", size: "lg" } }] }] }, /属性が見つかりません: size/],
    [{ ...wire, components: [{ ...wire.components[0], variants: [{ values: { variant: "dock", state: "hover" } }] }] }, /属性の値が見つかりません: state=hover/],
    [{ ...wire, components: [{ ...wire.components[0], variants: [{ values: { variant: "dock", state: "inactive" }, overrides: { missing: { visible: false } } }] }] }, /オーバーライド対象が見つかりません/],
    [{ ...wire, components: [{ ...wire.components[0], variants: [{ values: { variant: "dock", state: "inactive" }, overrides: { "tab-label": { id: "other" } } }] }] }, /上書きできない属性/],
    [{ ...wire, components: [{ ...wire.components[0], variants: [{ values: { variant: "dock", state: "inactive" }, overrides: { "tab-label": { style: { cornerRadii: { topLeft: 1, topRight: 1, bottomRight: 1, bottomLeft: 1 } } } } }] }] }, /cornerRadii/],
    [{ ...wire, components: [{ ...wire.components[0], variants: [{ values: { variant: "dock", state: "inactive" }, overrides: { "tab-label": { style: { fontFamily: "Unknown Sans" } } } }] }] }, /書体が見つかりません/],
    [{ ...wire, components: [{ ...wire.components[0], variants: [{ values: { variant: "dock", state: "inactive" }, overrides: { "tab-label": { style: { color: { type: "palette", id: "missing" } } } } }] }] }, /パレット色が見つかりません/],
    [{ ...wire, components: [{ ...wire.components[0], properties: [], variants: [] }] }, /at least 1|>=1|too_small|Too small/],
  ];
  for (const [value, message] of broken) assert.match(JSON.stringify(failure(parseDocument(JSON.stringify(value)))), message);
  const invalidInternal = design({ variant: "segment", state: "disabled" });
  assert.equal(serializeDocument(invalidInternal).type, "Failure");
});

test("コンポーネントの複製は差分のキーを複製した要素へ付け替え、色と書体の処理は差分も対象にする", () => {
  const copied = success(duplicateComponent(design(), "cp_tab"));
  const keys = Object.keys(copied.component.variants![1].overrides);
  assert.deepEqual(keys, [copied.component.node.id, (copied.component.node as FrameNode).children[0].id]);
  assert.equal(serializeDocument(copied.document).type, "Success");

  const accent = paletteColor({ id: "accent", color: "#2563eb" });
  const withRef: Document = { ...design({ variant: "dock", state: "active" }), palette: [accent],
    components: [{ ...tab, variants: tab.variants!.map((variant, index) => index === 1 ? { ...variant, overrides: { ...variant.overrides, "tab-root": { style: { fill: { type: "palette", id: "accent" } } } } } : variant) }] };
  assert.equal(serializeDocument(withRef).type, "Success");
  const detached = detachPaletteReferences(withRef, "accent");
  assert.equal((detached.components[0].variants![1].overrides["tab-root"].style as { fill?: unknown }).fill, "#2563eb");

  const withFont: Document = { ...design(), components: [{ ...tab, variants: [{ ...tab.variants![0], overrides: { "tab-label": { style: { fontFamily: "monospace" } } } }, ...tab.variants!.slice(1)] }] };
  assert.equal(fontFamilyUsage(withFont, "monospace"), 1);
});
