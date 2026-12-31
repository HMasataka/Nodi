import assert from "node:assert/strict";
import { Result } from "@praha/byethrow";
import { expect, test } from "vitest";

import { collectNodes } from "../src/document/documentNodes.ts";
import { createFontSubsetter } from "../src/document/fontSubset.ts";
import { readFileSync } from "node:fs";
import type { Color, Document, EmbeddedFont, Shadow } from "../src/document/types.ts";
import { commit, createHistory } from "../src/document/history.ts";
import { component, corners, document, ellipse, frame, icon, image, instance, note, paletteColor, path, rectangle, success, text } from "./support/factories.ts";
import { overrideValueIssues, serializeDocument } from "../src/persistence/format.ts";
import { testFontBytes, testFontSource } from "./support/fontFile.ts";
import * as commands from "../src/document/commands/index.ts";

const palette = (id: string) => ({ type: "palette" as const, id });
const shadow = (color: Color): Shadow => ({ kind: "outer", color, offsetX: 0, offsetY: 1, blur: 2, spread: 0 });
const font = (id: string, family: string): EmbeddedFont => ({ id, family, style: "normal", weight: [400, 400], source: testFontSource({ family }) });
const gradient = (id: string) => ({ type: "radial" as const, center: { x: 0.5, y: 0.5 }, radius: 1, stops: [{ position: 0, color: palette(id) }, { position: 1, color: "#ffffff" }] });
const border = { top: { color: "#000000", width: 1 } };
const go = (frameId: string) => ({ type: "navigate" as const, frameId });
const size = (value: string) => ({ type: "variant" as const, values: { size: value, tone: "light" } });

/**
 * 文書が持てるものをすべて持つ見本。テーマ・余白・変数・パレットの色・フォント・操作の行き先は、使う場所（要素・上書き・組み合わせの差分・slot の中身・
 * フォントの変数）ごとに別のものを置く。1 つを何か所かで使うと、見落とした場所があっても、ほかの場所の扱いに隠れて気づけない。
 */
function sample(): Document {
  const places = ["node", "definition", "slotted", "override", "variant"];
  const tab = component({ id: "cp_tab", name: "タブ", node: frame({ id: "tab-root", children: [text({ id: "tab-label" })] }),
    properties: [{ name: "state", values: ["a", "b", "c", "d", "e"] }],
    variants: ["a", "b", "c", "d"].map((state) => ({ values: { state }, overrides: {} })) });
  const card = component({ id: "cp_card", name: "カード",
    node: frame({ id: "card-root", theme: "definition", interactions: { hover: size("m"), click: go("next-definition") }, children: [
      frame({ id: "card-body", paddingRef: "sp_definition", gapRef: "sp_definition", layoutMode: "vertical", children: [rectangle({ id: "card-inner" })] }),
      rectangle({ id: "card-box", variableRefs: { cornerRadius: "vr_zero" }, style: { cornerRadii: corners(0), fill: palette("pc_definition") } }),
      text({ id: "card-label", variableRefs: { fontSize: "vr_definition" }, style: { fontFamily: "definition" } }),
      instance({ id: "card-tab", componentRef: "cp_tab", variant: { state: "a" }, interactions: { hover: { type: "variant", values: { state: "b" } } } }),
      frame({ id: "card-slot", slot: true, children: [rectangle({ id: "card-default" })] }),
    ] }),
    properties: [{ name: "size", values: ["s", "m"] }, { name: "tone", values: ["light"] }],
    variants: [{ values: { size: "s", tone: "light" }, overrides: {} }, { values: { size: "m", tone: "light" }, overrides: {
      "card-root": { width: 400 },
      "card-body": { theme: "variant", paddingRef: "sp_variant", gapRef: "sp_variant" },
      "card-box": { style: { fill: gradient("pc_variant"), border }, interactions: { hover: size("s"), click: go("next-variant") } },
      "card-label": { variableRefs: { fontSize: "vr_variant" }, style: { fontFamily: "variant" } },
      "card-tab": { variant: { state: "b" } },
    } }] });
  // slot に入れた要素とインスタンスを、定義の中にも持つ。
  const page = component({ id: "cp_page", name: "ページ", node: frame({ id: "page-root", children: [
    instance({ id: "page-card", componentRef: "cp_card", slots: { "card-slot": [frame({ id: "page-slotted" }), instance({ id: "page-only", componentRef: "cp_only" })] } }),
  ] }) });
  const only = component({ id: "cp_only", name: "slot の中だけ", node: frame({ id: "only-root" }) });
  const unused = component({ id: "cp_unused", name: "未使用", node: frame({ id: "unused-root" }) });
  return {
    ...document(
      frame({ id: "screen", theme: "node", paddingRef: "sp_node", gapRef: "sp_node", children: [
        rectangle({ id: "box", variableRefs: { strokeWidth: "vr_node" }, style: { fill: palette("pc_node") }, interactions: { click: go("next-node") } }),
        rectangle({ id: "box-2", x: 120 }), rectangle({ id: "box-3", x: 400 }),
        text({ id: "label", content: "見出し", variableRefs: { font: "vr_font" }, marks: [{ start: 0, end: 1, color: palette("pc_mark") }] }),
        text({ id: "styled", textStyle: { id: "ts_used", changed: ["letterSpacing"] }, style: { fontFamily: "text-style", fontWeight: 700, fontSize: 16, lineHeight: 1.2 } }),
        text({ id: "title", variableRefs: { fontSize: "vr_size" }, style: { fontFamily: "node" } }),
        icon({ id: "house" }), image({ id: "photo" }), ellipse({ id: "dot", shadows: [shadow(palette("pc_shadow"))] }),
        path({ id: "line", animations: [{ id: "an_1", name: "動き", trigger: "load", duration: 1000, delay: 0, repeat: 1,
          tracks: [{ property: "opacity", keyframes: [{ time: 0, value: 0, easing: "linear" }] }] }] }),
      ] }),
      rectangle({ id: "bordered", variableRefs: { cornerRadius: "vr_border" }, style: { cornerRadii: corners(0), border } }),
      instance({ id: "card", componentRef: "cp_card", variant: { size: "m", tone: "light" }, overrides: {
        "card-body": { theme: "override", paddingRef: "sp_override", gapRef: "sp_override" },
        "card-label": { variableRefs: { fontSize: "vr_override" }, style: { fontFamily: "override", color: palette("pc_override") } },
        "card-tab": { variant: { state: "c" }, interactions: { hover: { type: "variant", values: { state: "d" } }, click: go("next-override") } }, "card-tab/tab-label": { opacity: 0.5, textStyle: { id: "ts_override", changed: ["fontWeight"] } },
      }, slots: { "card-slot": [
        frame({ id: "slotted", theme: "slotted", paddingRef: "sp_slotted", gapRef: "sp_slotted", style: { fill: palette("pc_slotted") } }),
        text({ id: "slotted-label", variableRefs: { fontSize: "vr_slotted" }, style: { fontFamily: "slotted" } }),
      ] } }),
      instance({ id: "page", componentRef: "cp_page", slots: { "page-card/card-slot": [rectangle({ id: "nested-slotted", interactions: { click: go("next-slotted") } })] } }),
      instance({ id: "plain", componentRef: "cp_card", interactions: { hover: size("m"), click: { type: "none" } } }),
      ...places.map((place) => frame({ id: `next-${place}` })),
      frame({ id: "list", layoutMode: "vertical", repeat: { componentRef: "cp_card", fields: [{ name: "大きさ", attribute: "variant" }, { name: "色", target: "card-box", attribute: "fill" },
        { name: "文字色", target: "card-label", attribute: "fill" }, { name: "状態", target: "card-tab", attribute: "variant" }],
      rows: [{ 大きさ: { size: "m", tone: "light" }, 色: gradient("pc_repeat"), 文字色: palette("pc_repeat"), 状態: { state: "c" } }, {}] } }),
      note({ id: "memo" }),
    ),
    components: [tab, card, page, only, unused],
    themes: ["既定", ...places, "未使用"],
    palette: [...places, "repeat", "mark", "shadow", "unused"].map((place) => paletteColor({ id: `pc_${place}`, name: place, themes: { node: "#00ff00" } })),
    spacing: [...places, "unused"].map((place) => ({ id: `sp_${place}`, name: place, value: 12 })),
    fonts: [...[...places, "variable", "text-style", "unused"].map((place) => font(`ft_${place}`, place)), { ...font("ft_glyphs", "字形あり"), source: testFontSource({ family: "字形あり", characters: "あ鑿鬱" }) }],
    textStyles: [
      { id: "ts_used", name: "見出し", fontFamily: "text-style", fontWeight: 700, fontSize: 16, lineHeight: 1.2, letterSpacing: 0, variableRefs: { fontSize: "vr_text_style" } },
      { id: "ts_override", name: "上書き", fontFamily: "default", fontWeight: 400, fontSize: 12, lineHeight: 1.5, letterSpacing: 1 },
    ],
    variables: [
      { id: "vr_text_style", name: "文字スタイル", type: "number", value: 16, themes: { node: 18 } },
      ...[...places, "size", "unused"].map((place) => ({ id: `vr_${place}`, name: place, type: "number" as const, value: 16, themes: { node: 20 } })),
      ...["zero", "border"].map((name) => ({ id: `vr_${name}`, name, type: "number" as const, value: 0 })),
      { id: "vr_font", name: "書体", type: "font", family: "variable", weight: 400 },
    ],
  };
}

// ページを分けた文書で試し、最上位に置くコマンドがページを付け忘れないことも確かめる。
const unpaged = sample();
const original: Document = { ...unpaged, pages: [{ id: "pg_a", name: "A" }, { id: "pg_b", name: "B" }], children: unpaged.children.map((node, index) => ({ ...node, page: index % 2 === 0 ? "pg_a" : "pg_b" })) };
const subsetter = await createFontSubsetter(readFileSync("node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm"));
const nodes = collectNodes(original.children);
const ids = nodes.map((node) => node.id);
const instanceIds = nodes.flatMap((node) => node.type === "instance" ? [node.id] : []);
const definitionIds = original.components.flatMap((item) => collectNodes([item.node]).map((node) => node.id));
const overrideKeys = [...definitionIds, "card-tab/tab-label", "page-card/card-label"];
const slotKeys = ["card-slot", "page-card/card-slot"];
const componentIds = original.components.map((item) => item.id);
const variants = original.components.flatMap((item) => (item.variants ?? []).map((variant) => [item.id, variant.values] as const));
const properties = original.components.flatMap((item) => (item.properties ?? []).map((property) => [item.id, property] as const));
const themes = original.themes!;
const paletteIds = original.palette.map((item) => item.id);
const spacingIds = original.spacing.map((item) => item.id);
const pageIds = original.pages!.map((item) => item.id);
const textStyleIds = original.textStyles!.map((item) => item.id);
const variableIds = original.variables!.map((item) => item.id);
// 文書にない色も渡し、参照先のない色を置いた文書ができないことを確かめる。
const colors: Color[] = ["#112233", palette("pc_unused"), palette("missing")];
const boxStyles = colors.flatMap((color) => [{ fill: color }, { stroke: { color, width: 2 } }, { border: { top: { color, width: 1 } } },
  { fill: { type: "linear" as const, start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, stops: [{ position: 0, color }, { position: 1, color }] } }]).concat({ cornerRadii: corners(8) } as never);
const overridePatches = [
  { opacity: 0.5 }, { theme: "未使用" }, { theme: "missing" }, { padding: 8 }, { gapRef: "sp_unused" }, { gapRef: "missing" }, { interactions: { click: go("screen") } }, { interactions: { click: go("missing") } }, { interactions: { hover: size("m") } }, { variant: { state: "d" } }, { variant: { state: "missing" } },
  { variableRefs: { cornerRadius: "vr_unused" } }, { variableRefs: { fontSize: "vr_zero" } }, { style: { fontFamily: "unused" } }, { style: { fontFamily: "missing" } },
  ...colors.map((color) => ({ style: { color } })), ...boxStyles.map((style) => ({ style })),
];

function combinations<A, B>(first: readonly A[], second: readonly B[]): [A, B][] {
  return first.flatMap((a) => second.map((b): [A, B] => [a, b]));
}
const single = <T>(values: readonly T[]): [T][] => values.map((value) => [value]);

type Commands = typeof commands;
// 編集しない関数。文書を読むだけのものと、文書を受け取らないもの。
const READ_ONLY = ["combineIssue", "createDocument", "findNode", "findParent", "inheritedTheme", "isScreenChild", "measureSelectionSpacing", "measureTextIconAlignment", "nextThemeName", "nextVariableName"] as const;
type EditingCommand = Exclude<keyof Commands, (typeof READ_ONLY)[number]>;
type ArgumentsOf<K extends EditingCommand> = Parameters<Commands[K]> extends [Document, ...infer Rest] ? Rest : never;

/** 編集コマンドごとの、見本に対して試す引数（文書を除く）。失敗してもよいが、少なくとも 1 つは成功するものを入れる。 */
const attempts: { [K in EditingCommand]: ArgumentsOf<K>[] } = {
  alignNodes: single(["left", "centerX", "right", "top", "centerY", "bottom"] as const).map(([alignment]) => [["box", "box-2"], alignment]),
  alignTextIcon: [[["label", "house"], () => 1]],
  combineShapes: (["union", "subtract", "intersect"] as const).map((operation) => [["box", "box-2"], operation]),
  distributeNodes: [[["box", "box-2", "box-3"], "x", "equal"]],
  addAnimation: ids.map((id) => [id, { name: "動き", trigger: "hover" }]),
  removeAnimation: [["line", "an_1"]],
  setAnimationTiming: [["line", "an_1", { name: "速く", duration: 10, delay: 1, repeat: 2 }]],
  addKeyframe: [["line", "an_1", "x", { time: 5000, value: 1, easing: "ease-in" }], ["line", "an_1", "opacity", { time: 0, value: 1, easing: "linear" }]],
  setKeyframe: [["line", "an_1", "opacity", 0, { time: 5000 }]],
  removeKeyframe: [["line", "an_1", "opacity", 0]],
  addNode: combinations([undefined, ...ids], [
    { type: "frame" as const }, { type: "rectangle" as const }, { type: "ellipse" as const }, { type: "text" as const }, { type: "note" as const },
    { type: "image" as const, source: "data:image/png;base64,aGVsbG8=" }, { type: "path" as const, commands: path().commands },
    ...colors.map((color) => ({ type: "icon" as const, icon: "house", color })),
  ]).map(([parentId, input]) => [{ ...input, parentId, x: 0, y: 0, width: 10, height: 10 }]),
  setFrameLayout: combinations(ids, [{ padding: 8, gap: 4 }, { paddingRef: "sp_unused", gapRef: null }, { paddingRef: "missing" }, { layoutMode: "horizontal" as const }]),
  setNodeSizeConstraint: ids.flatMap((id) => [[id, "width", { mode: "hug" }], [id, "height", { mode: "fill", min: 10, max: 20 }]]),
  addSpacingToken: [["余白", 0]],
  removeSpacingToken: single(spacingIds),
  renameSpacingToken: spacingIds.map((id) => [id, "改名"]),
  setSpacingToken: combinations(spacingIds, [0, 40]),
  deleteNode: single(ids),
  deleteNodes: [[ids], [["box", "card"]]],
  duplicateNode: single(ids),
  reorderNode: combinations(ids, ["front", "backward"]),
  reparentNode: combinations(ids, [null, ...ids]).flatMap(([id, parentId]) => [[id, { parentId }], [id, { parentId, keep: "local", index: 0 }], [id, { parentId, page: "pg_b" }]]),
  setBorder: combinations(ids, [{}, ...colors.map((color) => ({ left: { color, width: 1 } }))]),
  setFrameStyle: combinations(ids, [{ clipContent: false }, ...boxStyles]),
  setImageFilters: [["photo", { brightness: 2 }]],
  setImageStyle: [["photo", { fit: "contain", cornerRadii: corners(4) }]],
  setNodeStyle: combinations(ids, boxStyles),
  setPath: [["line", { fillRule: "evenodd" }]],
  setTextContent: combinations(ids, ["", "短", "とても長い見出し"]),
  setTextMarkRange: colors.map((color) => ["label", { content: "見", start: 0, end: 1, patch: { color } }]),
  setTextMarks: [["label", []], ...colors.map((color): ArgumentsOf<"setTextMarks"> => ["label", [{ start: 0, end: 2, color }]])],
  setTextStyle: combinations(ids, [{ fontFamily: "unused" }, { fontFamily: "missing" }, { fontSize: 20, fontWeight: 700 }, ...colors.map((color) => ({ color }))]),
  addPaletteColor: [[{ name: "色", color: "#12345678" }]],
  duplicatePaletteColor: single(paletteIds),
  importPalette: [[[{ name: "色", color: "#123456" }, { name: "色", color: "#123456" }]]],
  removePaletteColor: single(paletteIds),
  renamePaletteColor: paletteIds.map((id) => [id, "改名"]),
  setPaletteColor: paletteIds.map((id) => [id, "#123456"]),
  createComponent: ids.map((sourceId) => [{ sourceId, name: "部品" }]),
  duplicateComponent: single(componentIds),
  removeComponent: single(componentIds),
  renameComponent: componentIds.map((id) => [id, "改名"]),
  createInstance: combinations(componentIds, [undefined, "screen", "slotted", "card"]).map(([componentRef, parentId]) => [{ componentRef, parentId, x: 0, y: 0 }]),
  detachInstance: single(instanceIds),
  expandRepeat: single(ids),
  setRepeat: [["list", null, overrideValueIssues], ...ids.flatMap((id): ArgumentsOf<"setRepeat">[] => ["variant", "content", "fill", "visible"].flatMap((attribute) =>
    [undefined, ...overrideKeys].flatMap((target) => ([{ state: "d" }, { state: "missing" }, "文字", "#112233", palette("pc_unused"), palette("missing"), null, true] as const).map((value): ArgumentsOf<"setRepeat"> =>
      [id, { componentRef: "cp_card", fields: [{ name: "項目", target, attribute: attribute as never }], rows: [{}, { 項目: value }] }, overrideValueIssues]))))],
  editInstanceOverride: [["plain", "card-inner", rectangle({ id: "card-inner" }), (scratch, id) => commands.setNodeStyle(scratch, id, { fill: palette("pc_unused") }), overrideValueIssues]],
  fillSlot: combinations(combinations(instanceIds, slotKeys), [[], ...ids.map((id) => [id])]).map(([[instanceId, slotId], nodeIds]) => [instanceId, slotId, nodeIds]),
  resetInstanceOverride: combinations(instanceIds, overrideKeys).flatMap(([id, key]) => [[id, key, overrideValueIssues], [id, key, overrideValueIssues, ["variableRefs"]], [id, key, overrideValueIssues, ["style.fontFamily"]]]),
  resetSlot: combinations(instanceIds, slotKeys),
  setComponentSlot: combinations(combinations(componentIds, definitionIds), [true, false]).map(([[componentId, nodeId], slot]) => [componentId, nodeId, slot]),
  setInstanceOverride: combinations(combinations(instanceIds, overrideKeys), overridePatches).map(([[id, key], patch]) => [id, key, patch, overrideValueIssues]),
  addComponentProperty: componentIds.map((id) => [id, "追加", ["x", "y"]]),
  addComponentVariant: [["cp_tab", { state: "e" }]],
  editComponentVariantOverride: variants.map(([id, values]) => [id, values, "card-inner", rectangle({ id: "card-inner" }), (scratch, nodeId) => commands.setOpacity(scratch, nodeId, 0.5), overrideValueIssues]),
  removeComponentProperty: properties.map(([id, property]) => [id, property.name]),
  removeComponentVariant: variants.map(([id, values]) => [id, values]),
  resetComponentVariantOverride: combinations(variants, overrideKeys).flatMap(([[id, values], key]) => [[id, values, key, overrideValueIssues], [id, values, key, overrideValueIssues, ["variableRefs"]]]),
  setComponentVariantOverride: combinations(combinations(variants, overrideKeys), overridePatches).map(([[[id, values], key], patch]) => [id, values, key, patch, overrideValueIssues]),
  setInstanceVariant: combinations(instanceIds, [{ size: "s" }, { size: "m" }]),
  updateComponentProperty: properties.flatMap(([id, property]) => [[id, property.name, { name: "改名" }],
    ...property.values.map((value): ArgumentsOf<"updateComponentProperty"> => [id, property.name, { renames: { [value]: "変更" } }]),
    ...property.values.map((value): ArgumentsOf<"updateComponentProperty"> => [id, property.name, { values: property.values.filter((item) => item !== value) }])]),
  setIcon: [["house", { icon: "star" }], ...colors.map((color): ArgumentsOf<"setIcon"> => ["house", { color }])],
  setNote: [["memo", { content: "", exportable: true }]],
  addTextStyle: [[], [{ fontFamily: "unused", variableRefs: { fontSize: "vr_size" } }], [{ fontFamily: "missing" }], [{ variableRefs: { fontSize: "vr_zero" } }], [{ variableRefs: { font: "vr_size" } }]],
  addTextStyleFrom: single(ids),
  applyTextStyle: combinations(ids, [null, ...textStyleIds, "missing"]),
  duplicateTextStyle: single(textStyleIds),
  removeTextStyle: single(textStyleIds),
  updateTextStyle: combinations(textStyleIds, [{ name: "改名" }, { fontSize: 0 }, { fontSize: 30 }, { fontFamily: "missing" }, { variableRefs: { fontSize: null, font: "vr_font" } }, { variableRefs: { fontSize: "vr_zero" } }]),
  addPage: [[], ["追加"]],
  moveNodesToPage: combinations(ids, pageIds).map(([id, page]) => [[id], page]),
  movePage: combinations(pageIds, [0, 1, 9]),
  removePage: single(pageIds),
  renamePage: combinations(pageIds, ["改名", ""]),
  addVariable: [[{ type: "number" }], [{ type: "font", family: "unused", weight: 700 }]],
  bindVariable: combinations(combinations(ids, ["cornerRadius", "strokeWidth", "fontSize", "font"] as const), [null, ...variableIds]).map(([[id, target], variableId]) => [id, target, variableId]),
  duplicateVariable: single(variableIds),
  removeVariable: single(variableIds),
  renameVariable: variableIds.map((id) => [id, "改名"]),
  setFontVariable: [["vr_font", { family: "unused" }], ["vr_font", { family: "missing" }]],
  setNumberVariable: combinations(variableIds, [0, 8]),
  setNumberVariableTheme: combinations(combinations(variableIds, themes), [null, 0, 8]).map(([[id, theme], value]) => [id, theme, value]),
  addFont: [[testFontBytes({ family: "追加" })]],
  subsetFont: original.fonts!.map((item) => [item.id, subsetter]),
  removeFont: single(original.fonts!.map((item) => item.id)),
  importSvgIcon: [[{ icon: { width: 24, height: 24, paths: [{ commands: path().commands, fillRule: "evenodd", style: path().style }] }, name: "取り込み", x: 0, y: 0, parentId: "screen" }]],
  addTheme: [[], ["追加"]],
  removeTheme: single(themes),
  renameTheme: themes.map((theme) => [theme, "改名"]),
  setFrameTheme: combinations(ids, [null, ...themes, "missing"]),
  setPaletteThemeColor: combinations(combinations(paletteIds, themes), [null, "#123456"]).map(([[id, theme], color]) => [id, theme, color]),
  setThemes: [[[]], [[...themes].reverse()], ...themes.map((theme): ArgumentsOf<"setThemes"> => [themes.filter((item) => item !== theme)])],
  moveNode: ids.map((id) => [id, 1, 2]),
  moveNodes: [[ids, 1, 2], [["box", "slotted"], 1, 2]],
  renameNode: ids.map((id) => [id, "改名"]),
  setAnnotation: combinations(ids, [null, "注記"]),
  changeInteractions: combinations(ids, [{ click: null }, { hover: null, click: { type: "back" as const } }, { click: go("missing") }]),
  setInteractions: combinations(ids, [{ click: null }, { click: go("screen") }, { click: go("missing") }, { hover: size("m") }, { hover: { type: "none" as const } }]),
  setBlendMode: combinations(ids, ["normal", "multiply"] as const),
  setGrain: combinations(ids, [{ size: 2, amount: 0.3 }, null]),
  setBlur: ids.map((id) => [id, 4]),
  setBlurs: ids.map((id) => [id, { blur: 4, backdropBlur: 4 }]),
  setBackdropBlur: combinations(ids, [4, 0]),
  setSkew: ids.map((id) => [id, { skewX: 20, skewY: -10 }]),
  setFlip: ids.map((id) => [id, { flipX: true, flipY: true }]),
  setPinnedEdge: combinations(ids, [null, "top", "bottom"] as const),
  setLayoutPositioning: combinations(ids, ["auto", "absolute"] as const),
  setMask: ids.map((id) => [id, true]),
  setNodeGeometry: ids.map((id) => [id, { x: 1, y: 2, width: 3, height: 4 }]),
  setOpacity: ids.map((id) => [id, 0]),
  setRotation: ids.map((id) => [id, -45]),
  setShadows: combinations(ids, [[], ...colors.map((color) => [shadow(color)])]),
  setVisible: ids.map((id) => [id, false]),
  toggleFlip: ids.map((id) => [[id], "x"]),
  toggleVisibility: [[ids]],
};

test("公開しているすべてのコマンドが、保存できるかの検査の対象か、編集しない関数の一覧にある", () => {
  const functions = Object.entries(commands).flatMap(([name, value]) => typeof value === "function" ? [name] : []);
  expect([...Object.keys(attempts), ...READ_ONLY].sort()).toEqual(functions.sort());
});

test("見本の文書は保存できる", () => {
  success(serializeDocument(original));
});

test.each(Object.keys(attempts) as EditingCommand[])("%s が成功したら、必ず保存できる", (name) => {
  const command = commands[name] as (document: Document, ...rest: unknown[]) => Result.Result<Document | { document: Document }, Error>;
  const unsaved: string[] = [];
  let succeeded = 0;
  for (const rest of attempts[name]) {
    const result = command(original, ...rest);
    if (Result.isFailure(result)) continue;
    succeeded += 1;
    // 使われなくなった色や、指す先がなくなった操作の指定は、履歴に積むときに外れる。
    const saved = serializeDocument(commit(createHistory(original), "document" in result.value ? result.value.document : result.value).present);
    if (Result.isFailure(saved)) unsaved.push(`${JSON.stringify(rest)}: ${saved.error[0].message}`);
  }
  expect(unsaved).toEqual([]);
  assert.ok(succeeded > 0, "成功する引数を 1 つ以上入れてください");
});
