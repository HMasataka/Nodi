import assert from "node:assert/strict";
import { test } from "vitest";

import { assetsPanelProps } from "./support/handlers.ts";
import { AssetsPanel, type AssetsPanelProps } from "../src/pages/editor/components/organisms/AssetsPanel/AssetsPanel.tsx";
import { component, frame } from "./support/factories.ts";
import { fakeEvent, mount } from "./support/mount.ts";

async function mountPanel(initial: Partial<AssetsPanelProps>) {
  let props: AssetsPanelProps = { ...assetsPanelProps, ...initial };
  const page = await mount(() => <AssetsPanel {...props} />);
  const row = (name: string) => {
    const found = page.all((element) => element.props.className === "asset-row-name" && element.textContent === name)[0];
    assert.ok(found, `行がありません: ${name}`);
    return found;
  };
  return {
    page,
    row,
    press: (name: string) => page.act(() => row(name).props.onClick()),
    change: (next: Partial<AssetsPanelProps>) => { props = { ...props, ...next }; return page.update(); },
    selected: () => page.all((element) => element.props.className === "asset-row-name" && element.props["aria-pressed"] === true).map((element) => element.textContent),
  };
}

const components = [component({ id: "card", name: "Card", node: frame({ id: "card-root" }) }), component({ id: "nav", name: "Nav", node: frame({ id: "nav-root" }) })];
const selecting = (id: string, componentRef: string) => ({ components: { ...assetsPanelProps.components, components, selectedInstance: { id, componentRef } } });

test("コンポーネントの行とキャンバスのインスタンスは、最後に選んだほうを選んだ状態にする", async () => {
  const panel = await mountPanel(selecting("card-1", "card"));
  assert.deepEqual(panel.selected(), ["Card"]);
  await panel.press("Nav");
  assert.deepEqual(panel.selected(), ["Nav"]);
  assert.ok(panel.page.has("Navの操作"));
  await panel.change(selecting("card-1", "card"));
  assert.deepEqual(panel.selected(), ["Nav"], "同じインスタンスを選んだままの再描画では変わらない");
  await panel.change(selecting("card-2", "card"));
  assert.deepEqual(panel.selected(), ["Card"], "参照元が同じでも、別のインスタンスを選べば移る");
});

test("属性の名前を変えられなかったときは、開いている属性を変えない", async () => {
  const card = component({ id: "card", name: "Card", node: frame(), properties: [{ name: "tone", values: ["Light"] }, { name: "size", values: ["Small"] }],
    variants: [{ values: { tone: "Light", size: "Small" }, overrides: {} }] });
  const panel = await mountPanel({ components: { ...assetsPanelProps.components, components: [card], onUpdateProperty: () => false } });
  await panel.press("Card");
  await panel.press("tone");
  await panel.page.act(() => panel.row("tone").props.onDoubleClick());
  const input = panel.page.get("属性名");
  await panel.page.act(() => input.props.onChange(fakeEvent(input, { currentTarget: { value: "size" } })));
  await panel.page.act(() => input.props.onKeyDown(fakeEvent(input, { key: "Enter" })));
  assert.deepEqual(panel.selected(), ["Card", "tone"]);
});

test("追加した余白と変数の行を選び、元に戻す操作で行が増えても選択を移さない", async () => {
  const gap = { id: "gap", name: "Gap", value: 8 };
  const inset = { id: "inset", name: "Inset", value: 16 };
  const radius = { id: "radius", name: "Radius", type: "number" as const, value: 4 };
  const border = { id: "border", name: "Border", type: "number" as const, value: 1 };
  const spacing = { ...assetsPanelProps.spacing, onCreate: () => "gap" };
  const variables = { ...assetsPanelProps.variables, onCreate: () => "radius" };
  const panel = await mountPanel({ spacing, variables });
  await panel.page.act(() => { panel.page.get("余白を追加").props.onClick(); panel.page.get("数値の変数を追加").props.onClick(); });
  await panel.change({ spacing: { ...spacing, tokens: [gap] }, variables: { ...variables, variables: [radius] } });
  assert.deepEqual(panel.selected(), ["Gap", "Radius"]);
  await panel.change({ spacing: { ...spacing, tokens: [gap, inset] }, variables: { ...variables, variables: [radius, border] } });
  assert.deepEqual(panel.selected(), ["Gap", "Radius"]);
});
