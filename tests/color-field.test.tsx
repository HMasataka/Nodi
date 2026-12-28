import assert from "node:assert/strict";
import { test } from "vitest";

import { ColorField } from "../src/pages/editor/components/molecules/ColorField/ColorField.tsx";
import { fakeEvent, mount } from "./support/mount.ts";

/** 色の欄。`change` で外から値を変える。 */
async function mountField(initial: string) {
  let value = initial;
  const changes: unknown[] = [];
  const page = await mount(() => <ColorField label="塗り" value={value} fallback="#000000" onChange={(color) => { changes.push(color); value = String(color); }} />);
  const field = (type: string) => page.all((element) => element.props.type === type)[0];
  return {
    changes,
    values: () => [field("color").props.value, field("number").props.value],
    type: (type: string, text: string) => page.act(() => field(type).props.onChange(fakeEvent(field(type), { currentTarget: { value: text } }))),
    leave: async (type: string) => { await page.act(() => field(type).props.onBlur()); await page.update(); },
    change: async (color: string) => { value = color; await page.update(); },
  };
}

test("元に戻すなどで外から色が変わったら、打ちかけの値も新しい色に置き換える", async () => {
  const field = await mountField("#11223380");
  await field.type("color", "#aabbcc");
  await field.type("number", "12");
  await field.change("#445566");
  assert.deepEqual(field.values(), ["#445566", "255"]);
  await field.leave("color");
  await field.leave("number");
  assert.deepEqual(field.changes, []);
});

test("欄を離れたときに変わった分だけを確定し、α が範囲の外なら元の値に戻す", async () => {
  const field = await mountField("#11223380");
  await field.type("color", "#aabbcc");
  assert.deepEqual(field.changes, []);
  await field.leave("color");
  assert.deepEqual(field.values(), ["#aabbcc", "128"]);
  await field.type("number", "256");
  await field.leave("number");
  assert.deepEqual(field.values(), ["#aabbcc", "128"]);
  await field.type("number", "0128");
  await field.leave("number");
  assert.deepEqual(field.values(), ["#aabbcc", "128"]);
  await field.type("number", "255");
  await field.leave("number");
  assert.deepEqual(field.values(), ["#aabbcc", "255"]);
  assert.deepEqual(field.changes, ["#aabbcc80", "#aabbcc"]);
});
