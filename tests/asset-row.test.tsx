import assert from "node:assert/strict";
import { test } from "vitest";

import { assetsPanelProps } from "./support/handlers.ts";
import { AssetsPanel, type AssetsPanelProps } from "../src/pages/editor/components/organisms/AssetsPanel/AssetsPanel.tsx";
import { component, frame, paletteColor } from "./support/factories.ts";
import { fakeEvent, mount } from "./support/mount.ts";

async function mountPanel() {
  const calls: unknown[][] = [];
  const record = (name: string) => (...values: unknown[]) => { calls.push([name, ...values]); };
  const props: AssetsPanelProps = {
    components: { ...assetsPanelProps.components, onRename: record("component"), onUpdateProperty: (...values) => { calls.push(["property", ...values]); return true; },
      components: [component({ id: "card", name: "Card", node: frame(), properties: [{ name: "tone", values: ["Light"] }], variants: [{ values: { tone: "Light" }, overrides: {} }] })] },
    themes: { ...assetsPanelProps.themes, themes: ["Day"], onRename: record("theme") },
    colors: { ...assetsPanelProps.colors, themes: ["Day"], palette: [paletteColor({ id: "ink", name: "Ink" })], onRename: record("color") },
    spacing: { ...assetsPanelProps.spacing, tokens: [{ id: "gap", name: "Gap", value: 8 }], onRename: record("spacing") },
    variables: { ...assetsPanelProps.variables, themes: ["Day"], onRename: record("variable"),
      variables: [{ id: "radius", name: "Radius", type: "number", value: 4 }, { id: "heading", name: "Heading", type: "font", family: "serif", weight: 600 }] },
    textStyles: { ...assetsPanelProps.textStyles, onChange: record("textStyle"),
      textStyles: [{ id: "title", name: "Title", fontFamily: "serif", fontWeight: 600, fontSize: 20, lineHeight: 1.2, letterSpacing: 0 }] },
  };
  const page = await mount(() => <AssetsPanel {...props} />);
  const nameOf = (name: string) => {
    const found = page.all((element) => element.props.className === "asset-row-name" && element.textContent === name)[0];
    assert.ok(found, `行がありません: ${name}`);
    return found;
  };
  await page.act(() => nameOf("Card").props.onClick());
  return { page, calls, nameOf };
}

const rows = [
  ["Card", "コンポーネント名", ["component", "card", "Next"]],
  ["tone", "属性名", ["property", "card", "tone", { name: "Next" }]],
  ["Day", "テーマの名前", ["theme", "Day", "Next"]],
  ["Ink", "色の名前", ["color", "ink", "Next"]],
  ["Gap", "余白の名前", ["spacing", "gap", "Next"]],
  ["Radius", "変数の名前", ["variable", "radius", "Next"]],
  ["Heading", "変数の名前", ["variable", "heading", "Next"]],
  ["Title", "文字スタイルの名前", ["textStyle", "title", { name: "Next" }]],
] as const;

test.each(rows)("%s の行は、名前のダブルクリックと「⋯」の「名前を変更」から名前を変える", async (name, label, expected) => {
  const { page, calls, nameOf } = await mountPanel();
  const finish = async () => {
    const input = page.get(label);
    await page.act(() => input.props.onChange(fakeEvent(input, { currentTarget: { value: "Next" } })));
    await page.act(() => input.props.onKeyDown(fakeEvent(input, { key: "Enter" })));
    assert.equal(page.has(label), false);
  };
  await page.act(() => nameOf(name).props.onDoubleClick());
  await finish();
  if (!page.has(`${name}の操作`)) await page.act(() => nameOf(name).props.onClick());
  await page.act(() => page.get(`${name}の操作`).props.onClick());
  const item = page.all((element) => element.props.role === "menuitem" && element.descendants.some((child) => child.textContent === "名前を変更"))[0];
  await page.act(() => item.props.onClick());
  await finish();
  assert.deepEqual(calls, [expected, expected]);
});

test("選べない行は名前を押しても選ばれず、「⋯」を常に出す", async () => {
  const { page, nameOf } = await mountPanel();
  assert.equal(nameOf("Day").tagName, "span");
  assert.ok(page.has("Dayの操作"));
  assert.ok(!page.has("Inkの操作"));
});
