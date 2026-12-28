import assert from "node:assert/strict";
import { test } from "vitest";

import { noOperation } from "./support/handlers.ts";
import { AssetsPanel, type AssetsPanelProps } from "../src/pages/editor/components/organisms/AssetsPanel/AssetsPanel.tsx";
import { component, frame, paletteColor } from "./support/factories.ts";
import { fakeEvent, mount } from "./support/mount.ts";

async function mountPanel() {
  const calls: unknown[][] = [];
  const record = (name: string) => (...values: unknown[]) => { calls.push([name, ...values]); };
  const props: AssetsPanelProps = {
    components: [component({ id: "card", name: "Card", node: frame(), properties: [{ name: "tone", values: ["Light"] }], variants: [{ values: { tone: "Light" }, overrides: {} }] })],
    onPlaceInstance: noOperation, onRenameComponent: record("component"), onDuplicateComponent: noOperation, onRemoveComponent: noOperation,
    onAddComponentProperty: noOperation, onUpdateComponentProperty: record("property"),
    palette: [paletteColor({ id: "ink", name: "Ink" })], onCreatePalette: noOperation, onImportPalette: noOperation, onRenamePalette: record("color"), onRecolorPalette: noOperation,
    onDuplicatePalette: noOperation, onDeletePalette: noOperation, themes: ["Day"], onRenameTheme: record("theme"),
    variables: [{ id: "radius", name: "Radius", type: "number", value: 4 }, { id: "heading", name: "Heading", type: "font", family: "serif", weight: 600 }], onRenameVariable: record("variable"),
    spacing: [{ id: "gap", name: "Gap", value: 8 }], spacingUsages: {}, onCreateSpacing: noOperation, onRenameSpacing: record("spacing"), onSetSpacing: noOperation, onRemoveSpacing: noOperation,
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
