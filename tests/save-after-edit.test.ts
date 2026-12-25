import assert from "node:assert/strict";
import { test } from "vitest";

import { serializeDocument } from "../src/persistence/format.ts";
import { spacingTokenUsage } from "../src/document/spacing.ts";
import { component, document, frame, instance, success } from "./support/factories.ts";
import type { Document, InstanceOverride } from "../src/document/types.ts";
import { removeSpacingToken, removeTheme, removeVariable, renameTheme, setThemes } from "../src/document/commands/index.ts";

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

test("組み合わせの差分だけが参照する変数を削除すると、参照を外して保存できる", () => {
  const doc = saved(success(removeVariable(referencedByVariant({ gap: 6, variableRefs: { cornerRadius: "radius" } }), "radius")));
  assert.deepEqual(variantOverrides(doc), { body: { gap: 6 } });
});

test("余白の使用数は、インスタンスの上書きと組み合わせの差分も数える", () => {
  const original = referencedByVariant({ paddingRef: "space", gapRef: "space" });
  assert.equal(spacingTokenUsage(original, "space"), 2);
  assert.equal(spacingTokenUsage({ ...original, children: [instance({ overrides: { body: { gapRef: "space" } } })] }, "space"), 3);
});
