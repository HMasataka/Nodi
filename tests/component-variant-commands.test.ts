import assert from "node:assert/strict";
import { test } from "vitest";

import { createAgentApi } from "../src/agent/api.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { addComponentProperty, addComponentVariant, createInstance, removeComponentProperty, removeComponentVariant, resetComponentVariantOverride, setComponentVariantOverride, setInstanceOverride, setInstanceVariant, updateComponentProperty } from "../src/document/commands/index.ts";
import { commit, createHistory, type DocumentHistory, undo } from "../src/document/history.ts";
import { component, document, failure, frame, instance, success, text } from "./support/factories.ts";
import type { Document, FrameNode, InstanceNode, TextNode } from "../src/document/types.ts";
import { overrideValueIssues, serializeDocument } from "../src/persistence/format.ts";

const tab = component({ id: "cp_tab", name: "Tab", node: frame({ id: "tab-root", width: 88, height: 30, style: { fill: "#eeeeee" }, children: [text({ id: "tab-label", name: "Label", content: "Tab", style: { color: "#555555" } })] }) });

function design(): Document {
  return { ...document(instance({ id: "tab", componentRef: "cp_tab", width: 88, height: 30 })), components: [tab] };
}

function valid(doc: Document): Document {
  success(serializeDocument(doc));
  return doc;
}

function rendered(doc: Document, index = 0): { root: FrameNode; label: TextNode } {
  const root = resolveDocumentInstances(doc).children[index] as FrameNode;
  return { root, label: root.children[0] as TextNode };
}

const instanceOf = (doc: Document, index = 0) => doc.children[index] as InstanceNode;

// state（inactive / active）× variant（dock / segment）の4通りを作る。
function withVariants(): Document {
  let doc = success(addComponentProperty(design(), "cp_tab", "state", ["inactive", "active"]));
  doc = success(addComponentProperty(doc, "cp_tab", "variant", ["dock", "segment"]));
  for (const values of [{ state: "active", variant: "dock" }, { state: "inactive", variant: "segment" }, { state: "active", variant: "segment" }]) doc = success(addComponentVariant(doc, "cp_tab", values));
  doc = success(setComponentVariantOverride(doc, "cp_tab", { state: "active", variant: "dock" }, "tab-root", { style: { fill: "#2563eb" } }, overrideValueIssues));
  doc = success(setComponentVariantOverride(doc, "cp_tab", { state: "active", variant: "dock" }, "tab-label", { style: { color: "#ffffff", fontWeight: 700 } }, overrideValueIssues));
  doc = success(setComponentVariantOverride(doc, "cp_tab", { state: "inactive", variant: "segment" }, "tab-root", { height: 24 }, overrideValueIssues));
  doc = success(setComponentVariantOverride(doc, "cp_tab", { state: "active", variant: "segment" }, "tab-root", { height: 24, style: { fill: "#2563eb" } }, overrideValueIssues));
  return valid(doc);
}

test("属性を足すと今の見た目が最初の組み合わせになり、組み合わせと差分を足して描ける", () => {
  const first = success(addComponentProperty(design(), "cp_tab", "state", ["inactive", "active"]));
  assert.deepEqual(first.components[0].variants, [{ values: { state: "inactive" }, overrides: {} }]);
  valid(first);
  const doc = withVariants();
  assert.deepEqual(doc.components[0].variants!.map((variant) => variant.values), [
    { state: "inactive", variant: "dock" }, { state: "active", variant: "dock" }, { state: "inactive", variant: "segment" }, { state: "active", variant: "segment" }]);
  const placed = success(createInstance(doc, { componentRef: "cp_tab", x: 0, y: 40, variant: { state: "active", variant: "dock" } }));
  assert.equal(rendered(placed.document, 1).root.style.fill, "#2563eb");
  const segment = success(createInstance(doc, { componentRef: "cp_tab", x: 0, y: 40, variant: { state: "inactive", variant: "segment" } }));
  assert.equal(segment.node.height, 24);
  failure(createInstance(doc, { componentRef: "cp_tab", x: 0, y: 0, variant: { state: "hover", variant: "dock" } }));
  failure(createInstance(design(), { componentRef: "cp_tab", x: 0, y: 0, variant: { state: "active" } }));

  const reset = success(resetComponentVariantOverride(doc, "cp_tab", { state: "active", variant: "dock" }, "tab-label", overrideValueIssues, ["style.fontWeight"]));
  assert.deepEqual(reset.components[0].variants![1].overrides["tab-label"], { style: { color: "#ffffff" } });
  failure(addComponentVariant(doc, "cp_tab", { state: "active", variant: "dock" }));
  failure(addComponentVariant(doc, "cp_tab", { state: "active" }));
  failure(setComponentVariantOverride(doc, "cp_tab", { state: "active", variant: "dock" }, "tab-label", { style: { cornerRadii: { topLeft: 1, topRight: 1, bottomRight: 1, bottomLeft: 1 } } }, overrideValueIssues));
  failure(setComponentVariantOverride(doc, "cp_tab", { state: "hover", variant: "dock" }, "tab-label", { style: { color: "#000000" } }, overrideValueIssues));
});

test("インスタンスの組み合わせを属性ごとに切り換え、上書きは残り、寸法は組み合わせに合わせる", () => {
  let doc = withVariants();
  doc = success(setInstanceOverride(doc, "tab", "tab-label", { content: "Demod" }, overrideValueIssues));
  doc = valid(success(setInstanceVariant(doc, "tab", { state: "active" })));
  assert.deepEqual(instanceOf(doc).variant, { state: "active", variant: "dock" });
  assert.equal(rendered(doc).root.style.fill, "#2563eb");
  assert.equal(rendered(doc).label.content, "Demod");

  doc = valid(success(setInstanceVariant(doc, "tab", { variant: "segment" })));
  assert.deepEqual(instanceOf(doc).variant, { state: "active", variant: "segment" });
  assert.equal(instanceOf(doc).height, 24);
  assert.equal(rendered(doc).label.content, "Demod");

  // 寸法を変えたインスタンスは、切り換えても寸法を保つ。
  const resized = { ...doc, children: [{ ...instanceOf(doc), height: 40 }] };
  assert.equal(instanceOf(success(setInstanceVariant(resized, "tab", { variant: "dock" }))).height, 40);

  failure(setInstanceVariant(doc, "tab", { state: "hover" }));
  failure(setInstanceVariant(doc, "tab", { size: "lg" }));
  failure(setInstanceVariant(design(), "tab", { state: "active" }));
});

test("使われている組み合わせ・値は外せず、名前と値の付け替えは組み合わせとインスタンスにも届く", () => {
  const doc = success(setInstanceVariant(withVariants(), "tab", { state: "active" }));
  assert.match(failure(removeComponentVariant(doc, "cp_tab", { state: "active", variant: "dock" })).message, /使っているインスタンス/);
  // 組み合わせを選んでいないインスタンスは最初の組み合わせを使っている。
  assert.match(failure(removeComponentVariant(withVariants(), "cp_tab", { state: "inactive", variant: "dock" })).message, /使っているインスタンス/);
  const removed = valid(success(removeComponentVariant(doc, "cp_tab", { state: "inactive", variant: "segment" })));
  assert.equal(removed.components[0].variants!.length, 3);

  const renamed = valid(success(updateComponentProperty(doc, "cp_tab", "state", { name: "status", renames: { active: "selected" } })));
  assert.deepEqual(renamed.components[0].properties![0], { name: "status", values: ["inactive", "selected"] });
  assert.deepEqual(instanceOf(renamed).variant, { variant: "dock", status: "selected" });
  assert.equal(rendered(renamed).root.style.fill, "#2563eb");

  const extended = valid(success(updateComponentProperty(doc, "cp_tab", "state", { values: ["inactive", "active", "disabled"] })));
  assert.deepEqual(extended.components[0].properties![0].values, ["inactive", "active", "disabled"]);
  assert.match(failure(updateComponentProperty(doc, "cp_tab", "state", { values: ["inactive"] })).message, /使っている値/);
  assert.match(failure(updateComponentProperty(doc, "cp_tab", "state", { name: "variant" })).message, /重複/);
  assert.match(failure(updateComponentProperty(doc, "cp_tab", "state", { renames: { active: "inactive" } })).message, /重複/);
});

test("属性を外すと組み合わせとインスタンスからも外れ、重複する組み合わせが残るときは拒否する", () => {
  const doc = success(setInstanceVariant(withVariants(), "tab", { state: "active" }));
  assert.match(failure(removeComponentProperty(doc, "cp_tab", "variant")).message, /重複/);
  let reduced = success(removeComponentVariant(doc, "cp_tab", { state: "inactive", variant: "segment" }));
  reduced = success(removeComponentVariant(reduced, "cp_tab", { state: "active", variant: "segment" }));
  reduced = valid(success(removeComponentProperty(reduced, "cp_tab", "variant")));
  assert.deepEqual(reduced.components[0].properties, [{ name: "state", values: ["inactive", "active"] }]);
  assert.deepEqual(instanceOf(reduced).variant, { state: "active" });
  assert.match(failure(removeComponentProperty(reduced, "cp_tab", "state")).message, /組み合わせが2つ以上/);

  const single = success(addComponentProperty(design(), "cp_tab", "state", ["inactive"]));
  const plain = valid(success(removeComponentProperty(success(setInstanceVariant(single, "tab", { state: "inactive" })), "cp_tab", "state")));
  assert.equal(Object.hasOwn(plain.components[0], "variants"), false);
  assert.equal(Object.hasOwn(instanceOf(plain), "variant"), false);
});

test("MCP から属性・組み合わせ・差分を編集してインスタンスを切り換え、1回の Undo で操作ごとに戻る", () => {
  let history: DocumentHistory = createHistory(design());
  const api = createAgentApi({ getDocument: () => history.present, getHistory: () => history, getSelectedId: () => null, apply: (next) => { history = commit(history, next); } });
  const call = (method: string, args: unknown) => dispatchAgentRequest(api, method, args);
  assert.equal(call("add_component_property", { componentId: "cp_tab", name: "state", values: ["inactive", "active"] }).ok, true);
  assert.equal(call("add_component_variant", { componentId: "cp_tab", values: { state: "active" } }).ok, true);
  const set = call("set_component_variant_override", { componentId: "cp_tab", values: { state: "active" }, childId: "tab-root", override: { style: { fill: "#2563eb" }, padding: 4 } });
  assert.equal(set.ok, true);
  assert.deepEqual((set as { data: { variants: { overrides: Record<string, unknown> }[] } }).data.variants[1].overrides["tab-root"], { style: { fill: "#2563eb" }, padding: 4 });
  assert.equal(call("set_component_variant_override", { componentId: "cp_tab", values: { state: "active" }, childId: "tab-root" }).ok, false);
  const switched = call("set_instance_variant", { id: "tab", values: { state: "active" } });
  assert.equal(switched.ok, true);
  assert.deepEqual((switched as { data: { variant: unknown } }).data.variant, { state: "active" });
  assert.equal(rendered(history.present).root.style.fill, "#2563eb");
  assert.equal(call("set_instance_variant", { id: "tab", values: { state: "hover" } }).ok, false);
  const placed = call("add_instance", { componentRef: "cp_tab", x: 0, y: 40, variant: { state: "active" } });
  assert.equal(placed.ok, true);
  const listed = call("list_components", {});
  assert.deepEqual((listed as { data: { components: { properties: unknown }[] } }).data.components[0].properties, [{ name: "state", values: ["inactive", "active"] }]);

  history = undo(history);
  history = undo(history);
  assert.equal(instanceOf(history.present).variant, undefined);
  assert.equal(rendered(history.present).root.style.fill, "#eeeeee");

  assert.equal(call("batch", { operations: [
    { method: "set_instance_variant", args: { id: "tab", values: { state: "active" } } },
    { method: "reset_component_variant_override", args: { componentId: "cp_tab", values: { state: "active" }, childId: "tab-root", paths: ["padding"] } },
  ] }).ok, true);
  assert.deepEqual(history.present.components[0].variants![1].overrides["tab-root"], { style: { fill: "#2563eb" } });
  assert.equal(call("remove_component_variant", { componentId: "cp_tab", values: { state: "active" } }).ok, false);
  assert.equal(call("update_component_property", { componentId: "cp_tab", name: "state", renames: { active: "on" } }).ok, true);
  assert.deepEqual(instanceOf(history.present).variant, { state: "on" });
  assert.equal(call("remove_component_property", { componentId: "cp_tab", name: "state" }).ok, false);
});
