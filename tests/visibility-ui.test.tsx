import assert from "node:assert/strict";
import { overrideValueIssues } from "../src/persistence/format.ts";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { CanvasNodes } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { LayersPanel } from "../src/pages/editor/components/organisms/LayersPanel/LayersPanel.tsx";
import { matchShortcut } from "../src/pages/editor/shortcuts.ts";
import { component, document, failure, frame, instance, rectangle, success, text } from "./support/factories.ts";
import { nextVisibility, VisibilityOverrides, visibilityTargets } from "../src/pages/editor/components/molecules/InstanceOverrides/InstanceOverrides.tsx";
import { resetInstanceOverride, setInstanceOverride, toggleVisibility } from "../src/document/commands/index.ts";

const interaction = { onNodePointerDown() {}, onResizePointerDown() {}, onNodePointerMove() {}, onNodePointerUp() {}, onImageError() {} };

test("選んだ要素の表示をまとめて切り換える。1つでも表示中なら全部を隠し、全部隠れていれば全部を表示する", () => {
  const design = document(rectangle({ id: "a" }), rectangle({ id: "b", visible: false }));
  const hidden = success(toggleVisibility(design, ["a", "b"]));
  assert.deepEqual(hidden.children.map((node) => node.visible), [false, false]);
  const shown = success(toggleVisibility(hidden, ["a", "b"]));
  assert.deepEqual(shown.children.map((node) => node.visible), [true, true]);
  assert.deepEqual(success(toggleVisibility(design, ["b"])).children.map((node) => node.visible), [true, true]);
  assert.match(failure(toggleVisibility(design, ["missing"])).message, /missing/);
  assert.equal(toggleVisibility(design, []).type, "Failure");
});

test("⇧⌘H（Windows・Linux では Ctrl+Shift+H）で表示を切り換え、Shift なしでは割り当てない", () => {
  assert.deepEqual(matchShortcut({ key: "H", metaKey: true, ctrlKey: false, shiftKey: true, altKey: false }, true), { id: "toggleVisible" });
  assert.deepEqual(matchShortcut({ key: "H", metaKey: false, ctrlKey: true, shiftKey: true, altKey: false }, false), { id: "toggleVisible" });
  assert.equal(matchShortcut({ key: "h", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }, true), null);
});

test("レイヤーの行の右端に目のボタンを置き、隠した行は薄くして斜線の目を出す", () => {
  const toggled: string[] = [];
  const markup = renderToStaticMarkup(<LayersPanel nodes={[rectangle({ id: "shown", name: "表示中" }), rectangle({ id: "hidden", name: "隠した", visible: false })]}
    selectedId="shown" onSelect={() => {}} onReorder={() => {}} onToggleVisible={(id) => toggled.push(id)} />);
  assert.match(markup, /class="layer-row is-hidden"[^>]*>.*?隠した/);
  assert.match(markup, /class="layer-visibility is-hidden" aria-label="隠したを表示する"/);
  assert.match(markup, /class="layer-visibility is-selected" aria-label="表示中を隠す"/);
  assert.doesNotMatch(renderToStaticMarkup(<LayersPanel nodes={[rectangle()]} selectedId={null} onSelect={() => {}} onReorder={() => {}} />), /layer-visibility/,
    "切り換えを受け取らないときはボタンを出さない");
});

test("隠した要素を選ぶと、格納している位置に薄い枠と「非表示」の札だけを出し、つまみは出さない", () => {
  const node = rectangle({ id: "ghost", x: 10, y: 20, width: 100, height: 40, visible: false });
  const selected = renderToStaticMarkup(<CanvasNodes nodes={[node]} selectedId="ghost" interaction={interaction} />);
  assert.match(selected, /class="canvas-hidden-selection" aria-hidden="true" style="left:10px;top:20px;width:100px;height:40px"><span class="canvas-size-label">非表示<\/span>/);
  assert.doesNotMatch(selected, /resize-handle/);
  assert.equal(renderToStaticMarkup(<CanvasNodes nodes={[node]} selectedId={null} interaction={interaction} />), "");
});

test("インスタンスの要素の表示を並べ、参照元と同じ値に戻す切り換えは上書きを外す", () => {
  const definition = frame({ id: "card", children: [text({ id: "title", name: "Title" }), text({ id: "badge", name: "Badge", visible: false })] });
  const design = { ...document(instance({ id: "use", componentRef: "cp" })), components: [component({ id: "cp", node: definition })] };
  const targets = visibilityTargets(definition, design.components, { title: { visible: false, content: "x" } });
  assert.deepEqual(targets.map(({ key, base, visible, overridden }) => [key, base, visible, overridden]), [["title", true, false, true], ["badge", false, false, false]]);
  assert.equal(nextVisibility(targets[0]), "reset");
  assert.deepEqual(nextVisibility(targets[1]), { visible: true });

  const markup = renderToStaticMarkup(<VisibilityOverrides node={definition} overrides={{ title: { visible: false } }} components={design.components}
    onSetOverride={() => {}} onResetVisibility={() => {}} />);
  assert.match(markup, /class="visibility-row is-overridden".*?Title.*?Titleの表示を元に戻す.*?Titleを表示する/);
  assert.match(markup, /class="visibility-row is-hidden-in-component".*?Badge.*?Badgeを表示する/);
  assert.doesNotMatch(markup, /property-help/, "UI の中で機能を文字で説明しない");

  // 表示の上書きだけを外し、文言の上書きは残す。
  const overridden = success(setInstanceOverride(design, "use", "title", { visible: false, content: "x" }, overrideValueIssues));
  const reset = success(resetInstanceOverride(overridden, "use", "title", overrideValueIssues, ["visible"]));
  assert.deepEqual(reset.children[0].type === "instance" ? reset.children[0].overrides : undefined, { title: { content: "x" } });
  const cleared = success(resetInstanceOverride(success(setInstanceOverride(design, "use", "badge", { visible: true }, overrideValueIssues)), "use", "badge", overrideValueIssues, ["visible"]));
  assert.deepEqual(cleared.children[0].type === "instance" ? cleared.children[0].overrides : undefined, {});
  assert.equal(resetInstanceOverride(reset, "use", "title", overrideValueIssues, ["visible"]).type, "Failure");
});
