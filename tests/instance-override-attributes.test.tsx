import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { applyOverride } from "../src/document/overrides.ts";
import { createAgentApi } from "../src/agent/api.ts";
import { createHistory } from "../src/document/history.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { component, corners, document, frame, image, instance, path, rectangle, sides, success, text } from "./support/factories.ts";
import type { Document, FrameNode, InstanceNode } from "../src/document/types.ts";
import { InstanceOverrides, overriddenAttributes } from "../src/pages/editor/components/molecules/InstanceOverrides/InstanceOverrides.tsx";
import { overrideValueIssues, parseDocument, serializeDocument } from "../src/persistence/format.ts";
import { removePaletteColor, removeSpacingToken, removeTheme, removeVariable, renameTheme, resetInstanceOverride, setInstanceOverride, setThemes } from "../src/document/commands/index.ts";

// 縦に並べたタブの一覧。インスタンスで横並びにしたり、ラベルの太さを変えたりする。
const tabs = component({ id: "cp_tabs", name: "タブ", node: frame({ id: "tabs-root", width: 300, height: 60, children: [
  frame({ id: "tabs-list", name: "一覧", width: 300, height: 40, layoutMode: "vertical", gap: 4, paddingRef: "sp_tab", style: { stroke: { color: "#000000", width: 1 } }, children: [
    rectangle({ id: "tab-a", width: 60, height: 20 }),
    rectangle({ id: "tab-b", width: 60, height: 20 }),
    text({ id: "tab-label", name: "ラベル", width: 60, height: 20, content: "Home" }),
  ] }),
  path({ id: "arrow", x: 0, y: 44, width: 20, height: 10 }),
] }) });

function design(overrides: InstanceNode["overrides"] = {}): Document {
  return { ...document(instance({ id: "use", componentRef: "cp_tabs", width: 300, height: 60, overrides })), components: [tabs],
    spacing: [{ id: "sp_tab", name: "タブ", value: 6 }, { id: "sp_wide", name: "広い", value: 20 }],
    variables: [{ id: "vr_radius", name: "角丸", type: "number", value: 12 }] };
}

const list = () => (tabs.node as FrameNode).children[0];

test("上書きは要素と同じ形の差分で、style などは属性ごとに重ね、それ以外は丸ごと置き換える", () => {
  const root = applyOverride(list(), { opacity: 0.5, style: { cornerRadii: corners(8) }, layoutMode: "horizontal", padding: sides(0), alignItems: "center", justifyContent: "space-between" });
  assert.equal(root.type, "frame");
  if (root.type !== "frame") return;
  assert.deepEqual([root.opacity, root.style.cornerRadii, root.style.stroke, root.layoutMode, root.padding, root.paddingRef, root.alignItems, root.justifyContent, root.gap],
    [0.5, corners(8), { color: "#000000", width: 1 }, "horizontal", sides(0), undefined, "center", "space-between", 4]);
  const kept = applyOverride(list(), { gap: 10 });
  assert.deepEqual(kept.type === "frame" ? [kept.paddingRef, kept.gap] : [], ["sp_tab", 10]);
  // 線の属性ごとに重ねる。破線は null で外す。
  const dashed = applyOverride(list(), { style: { stroke: { dash: [4, 2] } } });
  assert.deepEqual(dashed.type === "frame" ? dashed.style.stroke : undefined, { color: "#000000", width: 1, dash: [4, 2] });
  const solid = applyOverride(dashed, { style: { stroke: { dash: null } } });
  assert.deepEqual(solid.type === "frame" ? solid.style.stroke : undefined, { color: "#000000", width: 1 });
  const label = applyOverride(text({ style: { color: "#000000" } }), { style: { fontSize: 20, fontWeight: 700, fontFamily: "serif", lineHeight: 1.2, letterSpacing: 1, textAlign: "center", color: "#ff0000" } });
  assert.deepEqual(label.type === "text" ? label.style : undefined,
    { fontSize: 20, color: "#ff0000", textAlign: "center", fontFamily: "serif", fontWeight: 700, lineHeight: 1.2, letterSpacing: 1 });
  const picture = applyOverride(image(), { style: { cornerRadii: corners(4) } });
  assert.deepEqual(picture.type === "image" ? picture.style.cornerRadii : undefined, corners(4));
  // 上書きでは既定値も明示する。並びに従う指定と裏返さない向きは、要素では属性を持たないことで表す。
  const placed = applyOverride(rectangle({ layoutPositioning: "absolute", flipX: true }), { layoutPositioning: "auto", flipX: false });
  assert.equal("layoutPositioning" in placed || "flipX" in placed, false);
  // 本文だけを上書きすると、本文の位置に結び付く装飾範囲は外す。
  const marked = applyOverride(text({ content: "Home", marks: [{ start: 0, end: 2, underline: true }] }), { content: "Top" });
  assert.equal(marked.type === "text" ? marked.marks : null, undefined);
});

test("これまで上書きできなかった位置・回転・自由配置・辺の線・影・破線・端と角・変数と共通余白の参照を上書きする", () => {
  const overrides: InstanceNode["overrides"] = {
    "tab-a": { layoutPositioning: "absolute", x: 12, y: 8, rotation: 45, shadows: [{ kind: "outer", color: "#00000033", offsetX: 0, offsetY: 2, blur: 4, spread: 0 }],
      // 辺の線は角丸と併用できないので、角丸も 0 に上書きする。
      style: { cornerRadii: corners(0), border: { bottom: { color: "#ff0000", width: 2 } } } },
    "tabs-list": { style: { stroke: { dash: [4, 2] } }, paddingRef: "sp_wide", variableRefs: { cornerRadius: "vr_radius" } },
    arrow: { style: { stroke: { color: "#000000", width: 2, cap: "round", join: "bevel" } } },
  };
  const original = design(overrides);
  for (const [key, override] of Object.entries(overrides)) {
    assert.deepEqual(overrideValueIssues(original, key === "arrow" ? (tabs.node as FrameNode).children[1] : key === "tabs-list" ? list() : (list() as FrameNode).children[0], override), [], key);
  }
  const resolved = resolveDocumentLayout(resolveDocumentInstances(original)).children[0];
  if (resolved.type !== "frame") assert.fail("インスタンスを解決できません");
  const resolvedList = resolved.children[0];
  if (resolvedList.type !== "frame") assert.fail("一覧がありません");
  const tab = resolvedList.children[0];
  assert.deepEqual([tab.x, tab.y, tab.rotation, tab.layoutPositioning, tab.shadows.length], [12, 8, 45, "absolute", 1]);
  assert.deepEqual(tab.type === "rectangle" ? tab.style.border : undefined, { bottom: { color: "#ff0000", width: 2 } });
  assert.deepEqual([resolvedList.padding, resolvedList.style.cornerRadii, resolvedList.style.stroke?.dash], [sides(20), corners(12), [4, 2]]);
  const arrow = resolved.children[1];
  assert.deepEqual(arrow.type === "path" ? [arrow.style.stroke?.cap, arrow.style.stroke?.join] : [], ["round", "bevel"]);
  // 保存して読み直しても同じ上書きになる。
  assert.deepEqual(success(parseDocument(success(serializeDocument(original)))), original);
});

test("値を上書きした属性は、上書きで参照も指定しない限り、定義の変数・共通余白の参照を外す", () => {
  const bound = component({ id: "cp_bound", node: frame({ id: "bound-root", children: [
    frame({ id: "panel", variableRefs: { cornerRadius: "vr_radius" }, paddingRef: "sp_tab", style: { cornerRadii: corners(12) } }),
  ] }) });
  const panel = (bound.node as FrameNode).children[0];
  const valued = applyOverride(panel, { style: { cornerRadii: corners(3) }, padding: sides(1) });
  assert.deepEqual([valued.variableRefs, valued.type === "frame" ? valued.paddingRef : null], [undefined, undefined]);
  const both = applyOverride(panel, { style: { cornerRadii: corners(3) }, variableRefs: { cornerRadius: "vr_radius" } });
  assert.deepEqual(both.variableRefs, { cornerRadius: "vr_radius" });
  const removed = applyOverride(panel, { variableRefs: { cornerRadius: null }, paddingRef: null });
  assert.deepEqual([removed.variableRefs, removed.type === "frame" ? removed.paddingRef : null], [undefined, undefined]);
});

test("上書きできない属性・定義のルート・要素として正しくない上書きは、読み込みで拒否する", () => {
  const json = JSON.parse(success(serializeDocument(design({ "tab-label": { style: { fontWeight: 700 }, opacity: 0.4 } }))));
  for (const overrides of [
    { "tab-a": { style: { fontSize: 12 } } }, { "tab-label": { padding: 4 } }, { "tab-label": { style: { fontWeight: 650 } } }, { "tab-a": { opacity: 2 } },
    { "tab-a": { isMask: true } }, { "tabs-list": { children: [] } }, { "tab-a": { id: "other" } }, { "tabs-root": { opacity: 0.5 } },
    { "tab-a": { style: { stroke: { color: "#000000", width: 1, cap: "round" } } } }, { "tabs-list": { theme: "dark" } }, { "tabs-list": { paddingRef: "missing" } },
    { "tabs-list": { variableRefs: { fontSize: "vr_radius" } } }, { "tab-a": { style: { cornerRadii: corners(4), border: { top: { color: "#000000", width: 1 } } } } },
  ]) {
    const broken = { ...json, children: [{ ...json.children[0], overrides }] };
    assert.equal(parseDocument(JSON.stringify(broken)).type, "Failure", JSON.stringify(overrides));
  }
});

test("編集と MCP で差分を重ね、属性のパスで一部だけを戻す。正しくない上書きはエラーにする", () => {
  const first = success(setInstanceOverride(design(), "use", "tab-label", { style: { fontSize: 18 } }, overrideValueIssues));
  const updated = success(setInstanceOverride(first, "use", "tab-label", { style: { textAlign: "right" } }, overrideValueIssues));
  const node = updated.children[0];
  assert.deepEqual(node.type === "instance" ? node.overrides["tab-label"] : undefined, { style: { fontSize: 18, textAlign: "right" } });
  const reset = success(resetInstanceOverride(success(setInstanceOverride(design(), "use", "tab-label", { content: "Top", style: { fontSize: 18, textAlign: "right" } }, overrideValueIssues)),
    "use", "tab-label", overrideValueIssues, ["style.fontSize"]));
  assert.deepEqual(reset.children[0].type === "instance" ? reset.children[0].overrides["tab-label"] : undefined, { content: "Top", style: { textAlign: "right" } });
  assert.equal(resetInstanceOverride(reset, "use", "tab-label", overrideValueIssues, ["style.fontSize"]).type, "Failure");
  assert.match((setInstanceOverride(design(), "use", "tab-a", { style: { fontSize: 18 } }, overrideValueIssues) as { error: Error }).error.message, /fontSize/);
  assert.equal(setInstanceOverride(design(), "use", "tabs-list", { padding: -1 }, overrideValueIssues).type, "Failure");
  assert.equal(setInstanceOverride(design(), "use", "tab-label", { style: { fontWeight: 450 } }, overrideValueIssues).type, "Failure");
  assert.equal(setInstanceOverride(design(), "use", "tabs-root", { opacity: 0.5 }, overrideValueIssues).type, "Failure", "定義のルートは指せない");
  assert.equal(setInstanceOverride(design(), "use", "tab-a", { isMask: true }, overrideValueIssues).type, "Failure");

  let current = design();
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; } });
  assert.equal(dispatchAgentRequest(api, "set_instance_override", { id: "use", childId: "tabs-list", override: { layoutMode: "horizontal", gap: 8, padding: 6 } }).ok, true);
  assert.equal(dispatchAgentRequest(api, "set_instance_override", { id: "use", childId: "tab-a", override: { opacity: 0.3, style: { cornerRadii: corners(2) } } }).ok, true);
  assert.equal(dispatchAgentRequest(api, "set_instance_override", { id: "use", childId: "tab-a", override: { x: 10, layoutPositioning: "absolute" } }).ok, true);
  assert.equal(dispatchAgentRequest(api, "set_instance_override", { id: "use", childId: "tab-a", override: { style: { fontWeight: 700 } } }).ok, false);
  assert.equal(dispatchAgentRequest(api, "reset_instance_override", { id: "use", childId: "tab-a", paths: ["x", "layoutPositioning"] }).ok, true);
  const use = current.children[0];
  assert.deepEqual(use.type === "instance" ? use.overrides : undefined,
    { "tabs-list": { layoutMode: "horizontal", gap: 8, padding: sides(6) }, "tab-a": { opacity: 0.3, style: { cornerRadii: corners(2) } } });
});

test("プロパティの上書きに定義の要素を並べ、上書きしている属性の名前を添える", () => {
  const overrides = { "tabs-list": { layoutMode: "horizontal" as const, gap: 8, x: 4 }, "tab-label": { content: "Top" } };
  assert.deepEqual(overriddenAttributes(tabs.node, [tabs], overrides), [{ key: "tabs-list", label: "一覧", names: ["並べ方", "間隔", "X"] }]);
  const markup = renderToStaticMarkup(<InstanceOverrides node={tabs.node} components={[tabs]} overrides={overrides} onOpen={() => {}} />);
  assert.match(markup, /title="一覧">一覧<\/span><span class="override-row-summary">並べ方・間隔・X<\/span>/);
  assert.match(markup, /<span class="override-row-summary">文言<\/span>/);
});

test("変数・共通余白・テーマ・パレット色を外す操作は、上書きの中の参照も取り残さない", () => {
  const base: Document = { ...design({
    "tabs-list": { variableRefs: { cornerRadius: "vr_radius" }, paddingRef: "sp_wide", theme: "dark", style: { fill: { type: "palette", id: "pc_brand" } } },
  }), themes: ["light", "dark"], palette: [{ id: "pc_brand", name: "Brand", color: "#123456" }] };
  const listOverride = (document: Document) => { const node = document.children[0]; return node.type === "instance" ? node.overrides["tabs-list"] : undefined; };
  assert.deepEqual(overrideValueIssues(base, list(), listOverride(base)!), []);

  const withoutVariable = success(removeVariable(base, "vr_radius"));
  assert.equal(listOverride(withoutVariable)?.variableRefs, undefined);
  const withoutSpacing = success(removeSpacingToken(base, "sp_wide"));
  assert.deepEqual([listOverride(withoutSpacing)?.paddingRef, listOverride(withoutSpacing)?.padding], [undefined, sides(20)]);
  assert.equal(listOverride(success(renameTheme(base, "dark", "night")))?.theme, "night");
  assert.equal(listOverride(success(removeTheme(base, "dark")))?.theme, undefined);
  assert.equal(setThemes(base, ["light"]).type, "Failure", "上書きで使っているテーマは一覧から外せない");
  assert.deepEqual(listOverride(success(removePaletteColor(base, "pc_brand")))?.style, { fill: "#123456" });
  for (const next of [withoutVariable, withoutSpacing, success(removeTheme(base, "dark")), success(removePaletteColor(base, "pc_brand"))]) {
    assert.equal(parseDocument(success(serializeDocument(next))).type, "Success");
  }
});
