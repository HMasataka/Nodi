import assert from "node:assert/strict";
import { test } from "vitest";

import { fontFamilyUsage } from "../src/document/fonts.ts";
import { serializeDocument } from "../src/persistence/format.ts";
import { spacingTokenUsage } from "../src/document/spacing.ts";
import { testFontSource } from "./support/fontFile.ts";
import { variantUsage } from "../src/document/instances.ts";
import { addComponentProperty, detachInstance, removeComponent, removeComponentProperty, removeComponentVariant, removeFont, removeSpacingToken, removeTheme, removeVariable, renameTheme, setComponentSlot, setFontVariable, setNumberVariable, setNumberVariableTheme, setThemes, updateComponentProperty } from "../src/document/commands/index.ts";
import { component, document, failure, frame, instance, rectangle, success, text } from "./support/factories.ts";
import type { Document, InstanceNode, InstanceOverride } from "../src/document/types.ts";

function saved(doc: Document): Document {
  success(serializeDocument(doc));
  return doc;
}

// 余白・テーマ・変数を、コンポーネントの組み合わせの差分だけが参照する文書。
function referencedByVariant(override: InstanceOverride): Document {
  return saved({
    ...document(), themes: ["ライト", "ダーク", "高コントラスト"], spacing: [{ id: "space", name: "余白", value: 12 }],
    variables: [{ id: "radius", name: "角丸", type: "number", value: 8 }],
    components: [component({ node: frame({ id: "root", children: [frame({ id: "body", padding: 4 })] }), properties: [{ name: "state", values: ["a", "b"] }],
      variants: [{ values: { state: "a" }, overrides: {} }, { values: { state: "b" }, overrides: { body: override } }] })],
  });
}
const variantOverrides = (doc: Document) => doc.components[0].variants![1].overrides;

test("組み合わせの差分だけが参照する余白を削除すると、値の直接指定に置き換えて保存できる", () => {
  const doc = saved(success(removeSpacingToken(referencedByVariant({ paddingRef: "space", gapRef: "space" }), "space")));
  assert.deepEqual(variantOverrides(doc), { body: { padding: { top: 12, right: 12, bottom: 12, left: 12 }, gap: 12 } });
});

test("組み合わせの差分だけが使うテーマの削除と改名に差分も従い、保存できる", () => {
  const original = referencedByVariant({ theme: "ダーク" });
  assert.deepEqual(variantOverrides(saved(success(removeTheme(original, "ダーク")))), {});
  assert.deepEqual(variantOverrides(saved(success(renameTheme(original, "ダーク", "夜")))), { body: { theme: "夜" } });
});

test("組み合わせの差分だけが使うテーマは、一覧の変更で外せない", () => {
  const original = referencedByVariant({ theme: "ダーク" });
  const result = setThemes(original, ["ライト", "高コントラスト"]);
  assert.match(result.type === "Failure" ? result.error.message : "", /使っているテーマは外せません: ダーク/);
  saved(success(setThemes(original, ["ダーク", "ライト"])));
});

test("組み合わせの差分だけが参照する変数を削除すると、削除済みとして残して保存できる", () => {
  const doc = saved(success(removeVariable(referencedByVariant({ gap: 6, variableRefs: { cornerRadius: "radius" } }), "radius")));
  assert.deepEqual([variantOverrides(doc), doc.variables?.map((item) => item.deleted)], [{ body: { gap: 6, variableRefs: { cornerRadius: "radius" } } }, [true]]);
});

test("余白の使用数は、インスタンスの上書きと組み合わせの差分も数える", () => {
  const original = referencedByVariant({ paddingRef: "space", gapRef: "space" });
  assert.equal(spacingTokenUsage(original, "space"), 2);
  assert.equal(spacingTokenUsage({ ...original, children: [instance({ overrides: { body: { gapRef: "space" } } })] }, "space"), 3);
});

// 入れ子のインスタンス（tab）の組み合わせを、文書のインスタンスの上書き・slot の中のインスタンスの上書き・組み合わせの差分が選んでいる文書。
function selectedByOverrides(): Document {
  const tab = component({ id: "cp_tab", node: frame({ id: "tab-root" }), properties: [{ name: "state", values: ["a", "b", "c"] }],
    variants: ["a", "b", "c"].map((state) => ({ values: { state }, overrides: {} })) });
  const bar = component({ id: "cp_bar", node: frame({ id: "bar-root", children: [instance({ id: "tab", componentRef: "cp_tab" }), frame({ id: "extra", slot: true })] }),
    properties: [{ name: "size", values: ["s", "m"] }], variants: [{ values: { size: "s" }, overrides: {} }, { values: { size: "m" }, overrides: { tab: { variant: { state: "b" } } } }] });
  const page = component({ id: "cp_page", node: frame({ id: "page-root", children: [instance({ id: "bar", componentRef: "cp_bar" })] }) });
  return saved({ ...document(
    instance({ id: "outer", componentRef: "cp_page", overrides: { "bar/tab": { opacity: 0.5, variant: { state: "b" } } } }),
    instance({ id: "host", componentRef: "cp_bar", slots: { extra: [instance({ id: "inner", componentRef: "cp_bar", overrides: { tab: { variant: { state: "b" } } } })] } }),
  ), components: [tab, bar, page] });
}
function selections(doc: Document): unknown[] {
  const [outer, host] = doc.children as InstanceNode[];
  return [outer.overrides["bar/tab"].variant, (host.slots!.extra[0] as InstanceNode).overrides.tab?.variant, doc.components[1].variants![1].overrides.tab?.variant];
}
const everywhere = (values: Record<string, string>) => [values, values, values];

test("属性の追加・改名と値の改名を、上書きで選んだ組み合わせにも反映して保存できる", () => {
  const original = selectedByOverrides();
  assert.deepEqual(selections(saved(success(addComponentProperty(original, "cp_tab", "tone", ["light", "dark"])))), everywhere({ state: "b", tone: "light" }));
  assert.deepEqual(selections(saved(success(updateComponentProperty(original, "cp_tab", "state", { name: "mode" })))), everywhere({ mode: "b" }));
  assert.deepEqual(selections(saved(success(updateComponentProperty(original, "cp_tab", "state", { renames: { b: "active" } })))), everywhere({ state: "active" }));
  // 同じ名前の属性を持つ別のコンポーネントの選択は変えない。
  assert.deepEqual(selections(saved(success(updateComponentProperty(original, "cp_bar", "size", { name: "state" })))), everywhere({ state: "b" }));
});

test("属性を外すと、上書きで選んだ組み合わせからも外して保存できる", () => {
  const withTone = success(addComponentProperty(selectedByOverrides(), "cp_tab", "tone", ["light"]));
  assert.deepEqual(selections(saved(success(removeComponentProperty(withTone, "cp_tab", "tone")))), everywhere({ state: "b" }));
});

test("上書きで選ばれている組み合わせは、理由を付けて削除を拒否する", () => {
  const original = selectedByOverrides();
  assert.match(failure(removeComponentVariant(original, "cp_tab", { state: "b" })).message, /使っているインスタンスがある組み合わせは外せません: state=b/);
  assert.equal(variantUsage(original, "cp_tab", { state: "b" }), 3);
  saved(success(removeComponentVariant(original, "cp_tab", { state: "c" })));
});

test("slot の中だけで使っているコンポーネントは、理由を付けて削除を拒否する", () => {
  const inner = component({ id: "cp_inner", node: frame({ id: "inner-root" }) });
  const host = component({ id: "cp_host", node: frame({ id: "host-root", children: [frame({ id: "extra", slot: true })] }) });
  const slotted = instance({ id: "host", componentRef: "cp_host", slots: { extra: [instance({ id: "slotted", componentRef: "cp_inner" })] } });
  const inDocument = saved({ ...document(slotted), components: [inner, host] });
  const inDefinition = saved({ ...document(), components: [inner, host, component({ id: "cp_page", node: frame({ id: "page-root", children: [slotted] }) })] });
  for (const original of [inDocument, inDefinition]) assert.match(failure(removeComponent(original, "cp_inner")).message, /使用中のコンポーネントは削除できません/);
});

test("定義の中の slot に入れたフレームには slot の印を付けられず、文書は変わらない", () => {
  const host = component({ id: "cp_host", node: frame({ id: "host-root", children: [frame({ id: "extra", slot: true })] }) });
  const page = component({ id: "cp_page", node: frame({ id: "page-root", children: [
    frame({ id: "own" }), instance({ id: "host", componentRef: "cp_host", slots: { extra: [frame({ id: "slotted" })] } }),
  ] }) });
  const original = saved({ ...document(), components: [host, page] });
  assert.match(failure(setComponentSlot(original, "cp_page", "slotted", true)).message, /定義の中に要素が見つかりません: slotted/);
  saved(success(setComponentSlot(original, "cp_page", "own", true)));
});

test("slot のあるコンポーネントのインスタンスを切り離すと、slot の印を外した普通のフレームになり、保存できる", () => {
  const inner = component({ id: "cp_inner", node: frame({ id: "inner-root", children: [frame({ id: "inner-slot", slot: true })] }) });
  const host = component({ id: "cp_host", node: frame({ id: "host-root", slot: true, children: [
    frame({ id: "empty", slot: true }), frame({ id: "filled", slot: true }), instance({ id: "nested", componentRef: "cp_inner" }),
  ] }) });
  const original = saved({ ...document(instance({ id: "host", componentRef: "cp_host", slots: { filled: [rectangle({ id: "content" })] } })), components: [inner, host] });
  const detached = success(detachInstance(original, "host"));
  assert.doesNotMatch(JSON.stringify(saved(detached.document).children), /"slot"/);
  assert.equal(detached.document.components, original.components);
});

test("フォントの変数だけが参照するフォントは、理由を付けて削除を拒否する", () => {
  const font = { id: "ft_x", family: "X", style: "normal" as const, weight: [400, 400] as [number, number], source: testFontSource({ family: "X" }) };
  const original = saved({ ...document(), fonts: [font], variables: [{ id: "title", name: "見出し", type: "font", family: "X", weight: 400 }] });
  assert.equal(failure(removeFont(original, "ft_x")).message, "X は 1 個のフォントの変数で使われているため外せません。先に書体を変えてください");
  assert.equal(fontFamilyUsage(original, "X"), 1);
  const withText = saved({ ...original, children: [text({ style: { fontFamily: "X" } })] });
  assert.match(failure(removeFont(withText, "ft_x")).message, /1 個のテキストと 1 個のフォントの変数で/);
  saved(success(removeFont(success(setFontVariable(original, "title", { family: "serif" })), "ft_x")));
});

// 値 0 の変数を角丸で参照したあとに辺線を付けた要素を、文書・定義・上書きのどれかに持つ文書。
const flat = { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 };
const border = { top: { color: "#000000", width: 1 } };
function borderedDocuments(): Document[] {
  const base = { ...document(), themes: ["ライト", "ダーク"], variables: [{ id: "radius", name: "角丸", type: "number" as const, value: 0 }] };
  const bordered = rectangle({ id: "bordered", variableRefs: { cornerRadius: "radius" }, style: { cornerRadii: flat, border } });
  const plain = component({ node: frame({ id: "root", children: [rectangle({ id: "box", variableRefs: { cornerRadius: "radius" }, style: { cornerRadii: flat } })] }) });
  return [
    { ...base, children: [bordered] },
    { ...base, components: [component({ node: frame({ id: "root", children: [bordered] }) })] },
    { ...base, components: [plain], children: [instance({ overrides: { box: { style: { border } } } })] },
    { ...base, components: [{ ...plain, properties: [{ name: "state", values: ["a"] }], variants: [{ values: { state: "a" }, overrides: { box: { style: { border } } } }] }] },
  ].map(saved);
}

test("辺線のある要素が角丸で参照する変数は、テーマごとの値も含めて 0 以外にできない", () => {
  for (const original of borderedDocuments()) {
    const expected = "辺線のある要素の角丸から参照されている変数は 0 以外にできません";
    assert.equal(failure(setNumberVariable(original, "radius", 8)).message, expected);
    assert.equal(failure(setNumberVariableTheme(original, "radius", "ダーク", 8)).message, expected);
    saved(success(setNumberVariableTheme(original, "radius", "ダーク", 0)));
  }
});

test("上書きだけが文字サイズで参照する変数は、テーマごとの値も含めて 0 にできない", () => {
  const base = { ...document(), themes: ["ライト", "ダーク"], variables: [{ id: "size", name: "文字", type: "number" as const, value: 16 }] };
  const label = component({ node: frame({ id: "root", children: [text({ id: "label" })] }) });
  const overrides = { label: { variableRefs: { fontSize: "size" } } };
  for (const original of [
    saved({ ...base, components: [label], children: [instance({ overrides })] }),
    saved({ ...base, components: [{ ...label, properties: [{ name: "state", values: ["a"] }], variants: [{ values: { state: "a" }, overrides }] }] }),
  ]) {
    assert.match(failure(setNumberVariable(original, "size", 0)).message, /文字サイズから参照されている変数は 0 にできません/);
    assert.match(failure(setNumberVariableTheme(original, "size", "ダーク", 0)).message, /文字サイズから参照されている変数は 0 にできません/);
    saved(success(setNumberVariable(original, "size", 20)));
  }
});

test("既定のテーマの削除で変数の既定の値が変わるときも、保存できない組み合わせになるなら拒否する", () => {
  for (const original of borderedDocuments()) {
    const themed = saved({ ...original, variables: [{ id: "radius", name: "角丸", type: "number", value: 0, themes: { "ダーク": 8 } }] });
    assert.match(failure(removeTheme(themed, "ライト")).message, /辺線のある要素の角丸から参照されている変数は 0 以外にできません/);
    saved(success(removeTheme(themed, "ダーク")));
  }
});
