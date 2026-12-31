import assert from "node:assert/strict";
import { test } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

import plugin, { layoutIssue } from "../scripts/no-symbol-layout.ts";

/** デザインの文書にある、すべてのテキストの本文。コンポーネントの定義と差分も含む。 */
function designTexts(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(designTexts);
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => key === "content" && typeof child === "string" ? [child] : designTexts(child));
}

test("文字記号のアイコンと、空白での位置合わせを見分ける", () => {
  for (const content of ["＋", "× ", "▼ 色", "色 ▾"]) assert.match(layoutIssue(content) ?? "", /^文字記号/, content);
  for (const content of ["幅  120", "　名前", "名前 ", "幅\u00a0120"]) assert.match(layoutIssue(content) ?? "", /^空白/, content);
  for (const content of ["224 × 176", "追加…", "1行目\n2行目", "Project card", "A → B"]) assert.equal(layoutIssue(content), null, content);
});

test("lint は要素の中の文字だけを調べ、属性と書式の空白は調べない", () => {
  const found: string[] = [];
  const rule = plugin.rules["no-symbol-layout"].create({ report: ({ message }) => { found.push(message); } });
  const literal = (value: string, parent: string) => ({ type: "JSXExpressionContainer", expression: { type: "Literal", value }, parent: { type: parent } });
  rule.JSXText({ type: "JSXText", value: "\n    名前\n  " });
  rule.JSXExpressionContainer(literal("＋", "JSXAttribute"));
  assert.deepEqual(found, []);
  rule.JSXText({ type: "JSXText", value: "↑" });
  rule.JSXExpressionContainer(literal(" ", "JSXElement"));
  assert.equal(found.length, 2);
});

test("エディタの画面案とサンプルに、文字記号のアイコンと空白での位置合わせがない", () => {
  const samples = readdirSync("samples").filter((name) => name.endsWith(".nodi")).map((name) => `samples/${name}`);
  assert.ok(samples.length > 0);
  for (const file of ["designs/nodi.nodi", ...samples]) {
    const texts = designTexts(JSON.parse(readFileSync(file, "utf8")));
    assert.ok(texts.length > 0, file);
    assert.deepEqual(texts.map(layoutIssue).filter(Boolean), [], file);
  }
});
