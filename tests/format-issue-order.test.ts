import { describeIssues } from "../src/document/issues.ts";
import { testFontSource } from "./support/fontFile.ts";
import { component, document, failure, frame, icon, instance, note, paletteColor, rectangle, text } from "./support/factories.ts";
import type { Document, DocumentNode } from "../src/document/types.ts";
import { expect, test } from "vitest";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const missing = { type: "palette" as const, id: "pc_missing" };

// 1 つの要素の並びに、位置ごとの検証で見つかる問題をまとめて置く。
function brokenNodes(prefix: string): DocumentNode[] {
  const wrong = (id: string) => frame({ id: `${prefix}${id}`, theme: "missing", paddingRef: "missing", variableRefs: { fontSize: "missing" }, style: { fill: missing } });
  return [
    text({ id: `${prefix}text`, content: "短い", style: { fontFamily: "missing", color: missing }, marks: [{ start: 0, end: 9, color: missing }] }),
    frame({ id: `${prefix}outer`, slot: true, children: [wrong("a"), icon({ id: `${prefix}a`, icon: "missing-icon" }), note({ id: `${prefix}memo` })] }),
    instance({ id: `${prefix}first`, componentRef: "cp_a", variant: { missing: "x" }, overrides: { missing: { opacity: 1 }, "a-root": { opacity: 1 }, "a-box": { children: [], style: { fill: missing } } }, slots: {
      "missing-1": [wrong("s1"), instance({ id: `${prefix}nested`, componentRef: "cp_a", variant: { missing: "y" }, overrides: { "missing-nested": {} } })],
      "missing-2": [frame({ id: `${prefix}s1`, slot: true })],
    } }),
    instance({ id: `${prefix}second`, componentRef: "cp_missing" }),
  ];
}

function broken(): Document {
  return {
    ...document(...brokenNodes("d-"), note({ id: "flipped", flipX: true, annotation: "注記" })),
    components: [
      component({ id: "cp_a", node: frame({ id: "a-root", children: [rectangle({ id: "a-box", shadows: [{ kind: "outer", color: missing, offsetX: 0, offsetY: 0, blur: 0, spread: 0 }] }), ...brokenNodes("a-")] }),
        properties: [{ name: "state", values: ["a", "a"] }, { name: "state", values: ["b"] }],
        variants: [{ values: { state: "a" }, overrides: { missing: {}, "a-box": { style: { stroke: { color: missing, width: 1 } } } } }, { values: { state: "z", other: "1" }, overrides: {} }] }),
      component({ id: "cp_half", node: frame({ id: "b-root", theme: "missing", children: [icon({ id: "a-box", icon: "missing-icon" })] }) }),
      component({ id: "cp_half", node: rectangle({ id: "half-root" }), properties: [{ name: "state", values: ["a"] }] }),
    ],
    themes: ["既定", "暗い", "暗い"],
    palette: [paletteColor({ themes: { "既定": "#000000", missing: "#000000" } }), paletteColor()],
    spacing: [{ id: "sp", name: "余白", value: 1 }, { id: "sp", name: "余白", value: 1 }],
    fonts: ["X", "X", "serif"].map((family) => ({ id: "ft", family, style: "normal", weight: [500, 400], source: testFontSource({ family: "X" }) })),
    variables: [{ id: "vr", name: "数値", type: "number", value: 0, themes: { "既定": 1 } }, { id: "vr", name: "書体", type: "font", family: "missing", weight: 400 }],
  };
}

const lines = (result: ReturnType<typeof serializeDocument> | ReturnType<typeof parseDocument>) => describeIssues(failure(result) as never).split("\n");

// 問題はこの順のまま利用者と MCP に見せる。検証を足す・並べ替えるときに、意図せず順番が変わっていないかを確かめる。
test("保存のときに見つかった問題を、決まった順番で返す", () => {
  expect(lines(serializeDocument(broken()))).toMatchInlineSnapshot(`
    [
      "themes.2: テーマ名が重複しています: 暗い",
      "palette.0.themes.既定: 最初のテーマの値は color に指定してください: 既定",
      "palette.0.themes.missing: テーマが見つかりません: missing",
      "children.1.children.0.theme: テーマが見つかりません: missing",
      "children.2.slots.missing-1.0.theme: テーマが見つかりません: missing",
      "components.0.node.children.2.children.0.theme: テーマが見つかりません: missing",
      "components.0.node.children.3.slots.missing-1.0.theme: テーマが見つかりません: missing",
      "components.1.node.theme: テーマが見つかりません: missing",
      "variables.0.themes.既定: 最初のテーマの値は value に指定してください: 既定",
      "variables.1.id: ID が重複しています: vr",
      "variables.1.family: 書体が見つかりません: missing",
      "children.1.children.0.variableRefs.fontSize: frame は fontSize に変数を参照できません",
      "children.2.slots.missing-1.0.variableRefs.fontSize: frame は fontSize に変数を参照できません",
      "components.0.node.children.2.children.0.variableRefs.fontSize: frame は fontSize に変数を参照できません",
      "components.0.node.children.3.slots.missing-1.0.variableRefs.fontSize: frame は fontSize に変数を参照できません",
      "fonts.0.weight: 太さの範囲は最小から最大の順に指定してください",
      "fonts.1.id: ID が重複しています: ft",
      "fonts.1.weight: 太さの範囲は最小から最大の順に指定してください",
      "fonts.1: 同じファミリ・斜体・太さのフォントが重複しています: X",
      "fonts.2.id: ID が重複しています: ft",
      "fonts.2.family: 組み込みの書体と同じ名前は使えません: serif",
      "fonts.2.weight: 太さの範囲は最小から最大の順に指定してください",
      "children.0.style.fontFamily: 書体が見つかりません: missing",
      "components.0.node.children.1.style.fontFamily: 書体が見つかりません: missing",
      "children.1.children.1.icon: アイコンが見つかりません: lucide/missing-icon",
      "components.0.node.children.2.children.1.icon: アイコンが見つかりません: lucide/missing-icon",
      "components.1.node.children.0.icon: アイコンが見つかりません: lucide/missing-icon",
      "children.1.children.2: メモは文書の最上位にだけ置けます: メモ",
      "children.4: メモは反転できません: メモ",
      "children.4: メモには注記を付けられません: メモ",
      "components.0.node.children.2.children.2: メモは文書の最上位にだけ置けます: メモ",
      "children.2.slots.missing-1.1.overrides.missing-nested: オーバーライド対象が見つかりません: missing-nested",
      "children.2.overrides.missing: オーバーライド対象が見つかりません: missing",
      "children.2.overrides.a-root: 定義のルートは上書きできません（インスタンス自身の属性で指定します）: a-root",
      "components.0.node.children.3.slots.missing-1.1.overrides.missing-nested: オーバーライド対象が見つかりません: missing-nested",
      "components.0.node.children.3.overrides.missing: オーバーライド対象が見つかりません: missing",
      "components.0.node.children.3.overrides.a-root: 定義のルートは上書きできません（インスタンス自身の属性で指定します）: a-root",
      "components.0.variants.0.overrides.missing: オーバーライド対象が見つかりません: missing",
      "components.0.properties.0.values: 属性の値が重複しています: state",
      "components.0.properties.1.name: 属性名が重複しています: state",
      "components.0.variants.0.values.state: 属性の値が見つかりません: state=a",
      "components.0.variants.1.values.other: 属性が見つかりません: other",
      "components.0.variants.1.values.state: 属性の値が見つかりません: state=z",
      "components.0.variants.1.values.state: 属性の値が見つかりません: state=z",
      "components.2: 属性と組み合わせは一緒に指定してください: cp_half",
      "children.2.slots.missing-1.1.variant: 組み合わせが見つかりません: missing=y",
      "children.2.variant: 組み合わせが見つかりません: missing=x",
      "components.0.node.children.3.slots.missing-1.1.variant: 組み合わせが見つかりません: missing=y",
      "components.0.node.children.3.variant: 組み合わせが見つかりません: missing=x",
      "children.1.slot: slot はコンポーネントの定義の中のフレームにだけ付けられます",
      "children.2.slots.missing-1: slot が見つかりません: missing-1",
      "children.2.slots.missing-2: slot が見つかりません: missing-2",
      "children.2.slots.missing-2.0.slot: slot はコンポーネントの定義の中のフレームにだけ付けられます",
      "components.0.node.children.3.slots.missing-1: slot が見つかりません: missing-1",
      "components.0.node.children.3.slots.missing-2: slot が見つかりません: missing-2",
      "components.0.node.children.3.slots.missing-2.0.slot: slot はコンポーネントの定義の中のフレームにだけ付けられます",
      "children.0.marks: 装飾範囲の順序または位置が不正です",
      "children.1.children.1.id: ID が重複しています: d-a",
      "children.2.slots.missing-2.0.id: ID が重複しています: d-s1",
      "palette.1.id: ID が重複しています: pc1",
      "components.0.node.children.1.marks: 装飾範囲の順序または位置が不正です",
      "components.0.node.children.2.children.1.id: ID が重複しています: a-a",
      "components.0.node.children.3.slots.missing-2.0.id: ID が重複しています: a-s1",
      "components.1.node.children.0.id: ID が重複しています: a-box",
      "components.2.id: ID が重複しています: cp_half",
      "children.3.componentRef: コンポーネント定義が見つかりません: cp_missing",
      "components.0.node.children.4.componentRef: コンポーネント定義が見つかりません: cp_missing",
      "components: コンポーネントの循環参照があります",
      "palette.children.0.style.color: 参照先のパレット色が見つかりません: pc_missing",
      "palette.children.0.marks.0.color: 参照先のパレット色が見つかりません: pc_missing",
      "palette.children.1.children.0.style.fill: 参照先のパレット色が見つかりません: pc_missing",
      "palette.children.2.overrides.a-box.style.fill: 参照先のパレット色が見つかりません: pc_missing",
      "palette.children.2.slots.missing-1.0.style.fill: 参照先のパレット色が見つかりません: pc_missing",
      "palette.components.0.node.children.0.shadows.0.color: 参照先のパレット色が見つかりません: pc_missing",
      "palette.components.0.node.children.1.style.color: 参照先のパレット色が見つかりません: pc_missing",
      "palette.components.0.node.children.1.marks.0.color: 参照先のパレット色が見つかりません: pc_missing",
      "palette.components.0.node.children.2.children.0.style.fill: 参照先のパレット色が見つかりません: pc_missing",
      "palette.components.0.node.children.3.overrides.a-box.style.fill: 参照先のパレット色が見つかりません: pc_missing",
      "palette.components.0.node.children.3.slots.missing-1.0.style.fill: 参照先のパレット色が見つかりません: pc_missing",
      "palette.components.0.variants.0.overrides.a-box.style.stroke.color: 参照先のパレット色が見つかりません: pc_missing",
      "spacing.1.id: ID が重複しています: sp",
      "children.1.children.0.paddingRef: 余白値が見つかりません: missing",
      "children.2.slots.missing-1.0.paddingRef: 余白値が見つかりません: missing",
      "components.0.node.children.2.children.0.paddingRef: 余白値が見つかりません: missing",
      "components.0.node.children.3.slots.missing-1.0.paddingRef: 余白値が見つかりません: missing",
      "children.2.overrides.a-box: Unrecognized key: "children"",
      "components.0.node.children.3.overrides.a-box: Unrecognized key: "children"",
      "components.0.variants.0.overrides.a-box.shadows.0.color: 参照先のパレット色が見つかりません: pc_missing",
      "components.0.variants.0.overrides.a-box.style.stroke.color: 参照先のパレット色が見つかりません: pc_missing",
    ]
  `);
});

test("読み込みのときに見つかった問題を、保存のときと同じ順番で返す", () => {
  const original = broken();
  // 保存形式だけが省く項目を外し、内部モデルと同じ内容の JSON にする。
  const json = JSON.stringify(original, (key, value) => key === "exportable" || key === "isMask" || key === "layoutWrap" || key === "kind" && value === "outer" ? undefined : value);
  const saving = lines(serializeDocument(original));
  const loading = lines(parseDocument(json));
  // 上書きを重ねた結果は、読み込みではほかの問題がないときにだけ確かめる。
  expect(loading).toEqual(saving.slice(0, loading.length));
  expect(saving.slice(loading.length).every((line) => line.includes(".overrides."))).toBe(true);
});
