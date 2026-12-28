import assert from "node:assert/strict";
import { test } from "vitest";

import type { DocumentNode, Stroke } from "../src/document/types.ts";
import { type FakeElement, mount } from "./support/mount.ts";
import { frame, icon, image, path, rectangle, text } from "./support/factories.ts";

import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { inspectorHandlers } from "./support/handlers.ts";

const stroke: Stroke = { color: "#000000", width: 2, dash: [4, 2] };
const uneven = { topLeft: 1, topRight: 2, bottomRight: 3, bottomLeft: 4 };
const nodes: readonly [string, DocumentNode][] = [
  ["矩形", rectangle({ style: { ...rectangle().style, stroke, cornerRadii: uneven }, shadows: [{ kind: "outer", color: "#000000", offsetX: 1, offsetY: 2, blur: 3, spread: 4 }], blur: 5,
    widthConstraint: { mode: "fixed", max: 300 } })],
  ["グラデーションの矩形", rectangle({ style: { ...rectangle().style, fill: { type: "radial", center: { x: 0.5, y: 0.5 }, radius: 0.5, stops: [{ position: 0, color: "#000000" }, { position: 1, color: "#ffffff" }] } } })],
  ["文字", text()],
  ["画像", image()],
  ["パス", path()],
  ["アイコン", icon()],
  ["フレーム", frame({ layoutMode: "vertical", padding: { top: 1, right: 2, bottom: 3, left: 4 }, gap: 5 })],
];

/** 画面の操作のうち、値を変えるものが呼ばれたら名前と値を記録する。 */
async function mountInspector(node: DocumentNode) {
  const calls: { name: string; value: unknown }[] = [];
  const handlers = Object.fromEntries(Object.keys(inspectorHandlers).filter((name) => name.startsWith("on")).map((name) => [name, (value: unknown) => { calls.push({ name, value }); }]));
  const view = await mount(() => <Inspector {...inspectorHandlers} {...handlers} onIcon={(value) => { calls.push({ name: "onIcon", value }); }} selected={node} />);
  const inputs = () => view.all((element) => element.tagName === "input" && element.props.type === "number");
  const enter = async (input: FakeElement, value: string) => {
    await view.act(() => input.props.onChange({ currentTarget: { value } }));
    await view.act(() => input.props.onBlur());
  };
  return { calls, inputs, enter };
}

test.each(nodes)("%sの数値欄は、空欄と数でない入力では確定せず元の値に戻す", async (_, node) => {
  const { calls, inputs, enter } = await mountInspector(node);
  assert.ok(inputs().length > 0);
  for (let index = 0; index < inputs().length; index += 1) {
    const shown = inputs()[index].props.value;
    for (const invalid of inputs()[index].props.placeholder === "なし" ? ["abc", "1e999"] : ["", " ", "abc", "1e999"]) {
      await enter(inputs()[index], invalid);
      assert.equal(inputs()[index].props.value, shown);
    }
  }
  assert.deepEqual(calls, []);
});

test("上限の欄を空にすると、上限をなくす", async () => {
  const { calls, inputs, enter } = await mountInspector(nodes[0][1]);
  const limit = inputs().find((input) => input.props.placeholder === "なし" && input.props.value === "300");
  assert.ok(limit);
  await enter(limit, "");
  assert.deepEqual(calls, [{ name: "onSizeConstraint", value: "width" }]);
});

test("範囲外の値は、断る理由を出せるように編集のコマンドへ渡す", async () => {
  const { calls, inputs, enter } = await mountInspector(rectangle({ style: { stroke, cornerRadii: uneven } }));
  const width = inputs().find((input) => input.props.value === "2" && input.props.min === "0");
  assert.ok(width);
  await enter(width, "-1");
  assert.equal(calls.length, 1);
});

test("書き方だけを変えた同じ値は確定しない", async () => {
  const { calls, inputs, enter } = await mountInspector(rectangle({ width: 120, opacity: 0.5 }));
  for (const [shown, typed] of [["120", "120.0"], ["50", "5e1"]]) {
    const input = inputs().find((element) => element.props.value === shown);
    assert.ok(input);
    await enter(input, typed);
  }
  assert.deepEqual(calls, []);
});
