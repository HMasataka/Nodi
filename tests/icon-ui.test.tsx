import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { applyOverride } from "../src/document/overrides.ts";
import { FloatingTools } from "../src/pages/editor/components/molecules/FloatingTools/FloatingTools.tsx";
import { iconCreationInput } from "../src/pages/editor/creation.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { LayersPanel } from "../src/pages/editor/components/organisms/LayersPanel/LayersPanel.tsx";
import { overrideTargetOf } from "../src/pages/editor/components/molecules/InstanceOverrides/InstanceOverrides.tsx";
import { component, frame, icon, instance } from "./support/factories.ts";
import { IconPicker, IconPickerField, iconResults, pushRecentIcon } from "../src/pages/editor/components/molecules/IconPicker/IconPicker.tsx";

const noOp = () => {};

test("選択肢は、検索が空なら名前の順に全部、検索すると名前の先頭で一致するものから並べる。最近使ったものは8個まで", () => {
  assert.ok(iconResults("").length > 1000);
  assert.equal(iconResults("arrow right")[0], "arrow-right");
  assert.ok(iconResults("arrow right").every((name) => name.includes("arrow") && name.includes("right")));
  assert.deepEqual(pushRecentIcon(["a", "b", "c"], "b"), ["b", "a", "c"]);
  assert.equal(pushRecentIcon(["1", "2", "3", "4", "5", "6", "7", "8"], "9").length, 8);
});

test("作成ツールのアイコンで選んだアイコンは、フレームを選んでいればその中、そうでなければ見えている範囲の中央に 24px 角で置く", () => {
  assert.deepEqual(iconCreationInput(undefined, "heart", { x: 500, y: 300 }), { type: "icon", icon: "heart", name: "heart", x: 488, y: 288, width: 24, height: 24 });
  assert.deepEqual(iconCreationInput(frame({ id: "card" }), "heart", { x: 500, y: 300 }), { type: "icon", icon: "heart", name: "heart", parentId: "card", x: 24, y: 50, width: 24, height: 24 });
});

test("作成ツールの画像の次にアイコンを置き、選択肢は検索欄・最近使ったもの・一覧・選んでいる名前を並べる", () => {
  const tools = renderToStaticMarkup(<FloatingTools drawTool="select" onDrawToolChange={noOp} onImportImage={async () => {}} timelineOpen={false} onToggleTimeline={noOp} onPickIcon={noOp} />);
  const labels = [...tools.matchAll(/aria-label="([^"]+)" title=/g)].map(([, label]) => label);
  assert.deepEqual(labels.slice(6, 8), ["画像", "アイコン"]);

  const picker = renderToStaticMarkup(<IconPicker selected="heart" recent={["heart", "star"]} onPick={noOp} onClose={noOp} />);
  assert.match(picker, /aria-label="アイコンを検索"/);
  assert.match(picker, /<h3 class="icon-picker-heading">最近使ったもの<\/h3><div class="icon-picker-grid">.*?aria-label="heart".*?aria-label="star"/);
  assert.match(picker, /class="icon-picker-tile is-selected" aria-label="heart" title="heart" aria-pressed="true"/);
  assert.match(picker, /<div class="icon-picker-footer"><span>heart<\/span><span class="icon-picker-library">lucide<\/span>/);
});

test("プロパティのアイコンの節に今のアイコンと名前の欄・線の太さ、色の節を置く。上書きの画面でも同じ欄で差し替える", () => {
  const node = icon({ id: "arrow", name: "矢印", icon: "arrow-up-right" });
  const markup = renderToStaticMarkup(<Inspector selected={node} onRename={noOp} onGeometry={noOp} onRotation={noOp} onOpacity={noOp} onShadows={noOp} onBlur={noOp}
    onMask={noOp} onTextContent={noOp} onTextStyle={noOp} onTextMarkRange={noOp} onShapeStyle={noOp} onFrameStyle={noOp} onFrameLayout={noOp} onSizeConstraint={noOp}
    onImageStyle={noOp} onPath={noOp} onDuplicate={noOp} onDelete={noOp} onReorder={noOp} onExportFrame={noOp} onCopyId={noOp} onOpenAnimation={noOp}
    onAddAnimation={noOp} isExporting={false} onCreateComponent={noOp} onGoToDefinition={noOp} onSetOverride={noOp} onDetach={noOp} />);
  const sections = [...markup.matchAll(/aria-labelledby="inspector-([a-z]+)"/g)].map(([, id]) => id);
  assert.deepEqual(sections.slice(0, 3), ["geometry", "icon", "iconcolor"]);
  assert.match(markup, /class="icon-picker-field"[^>]*>.*?<span class="icon-picker-field-name">arrow-up-right<\/span>/);
  assert.match(markup, /線の太さ/);
  assert.match(renderToStaticMarkup(<IconPickerField icon="heart" onPick={noOp} />), /aria-haspopup="dialog" aria-expanded="false"/);

  const definition = component({ id: "cp", node: frame({ id: "root", children: [node] }) });
  const target = overrideTargetOf(definition.node, [definition], "arrow")!;
  const override = renderToStaticMarkup(<Inspector selected={instance({ componentRef: "cp", overrides: { arrow: { icon: "heart" } } })} onRename={noOp} onGeometry={noOp} onRotation={noOp} onOpacity={noOp} onShadows={noOp} onBlur={noOp}
    onMask={noOp} onTextContent={noOp} onTextStyle={noOp} onTextMarkRange={noOp} onShapeStyle={noOp} onFrameStyle={noOp} onFrameLayout={noOp} onSizeConstraint={noOp}
    onImageStyle={noOp} onPath={noOp} onDuplicate={noOp} onDelete={noOp} onReorder={noOp} onExportFrame={noOp} onCopyId={noOp} onOpenAnimation={noOp}
    onAddAnimation={noOp} isExporting={false} onCreateComponent={noOp} onGoToDefinition={noOp} onSetOverride={noOp} onDetach={noOp}
    override={{ instanceName: "Button", node: applyOverride(target.node, { icon: "heart" }), override: { icon: "heart" }, inAutoLayout: false, onBack: noOp, onResetAll: noOp, onReset: noOp }} />);
  assert.match(override, /<div class="override-field is-overridden"><div class="override-control"><div class="icon-picker-field-anchor">.*?icon-picker-field-name">heart<\/span>/);
});

test("レイヤーでは、アイコン要素の行の印にそのアイコン自体を出す", () => {
  const markup = renderToStaticMarkup(<LayersPanel nodes={[icon({ id: "a", name: "矢印", icon: "arrow-up-right" })]} selectedId={null} onSelect={noOp} onReorder={noOp} />);
  assert.match(markup, /<svg class="icon layer-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M/);
  assert.doesNotMatch(markup, /stroke-width="1.5"/, "汎用の印ではなくアイコン集の形");
});
