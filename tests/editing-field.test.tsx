import assert from "node:assert/strict";
import { test } from "vitest";
import { useState } from "react";

import type { Fill, FillStop, LinearFill } from "../src/document/types.ts";

import { Canvas } from "../src/pages/editor/components/organisms/Canvas/Canvas.tsx";
import { Field } from "../src/pages/editor/components/atoms/Field/Field.tsx";
import { FillEditor } from "../src/pages/editor/components/molecules/FillEditor/FillEditor.tsx";
import { noOperation } from "./support/handlers.ts";
import { document, rectangle } from "./support/factories.ts";
import { type FakeElement, fakeEvent, mount } from "./support/mount.ts";

type Page = Awaited<ReturnType<typeof mount>>;

/** 要素を押す。ブラウザと同じく、親の capture の処理から順に呼び、フォーカスはその後に移る。 */
async function pointerDown(page: Page, target: FakeElement) {
  const ancestors: FakeElement[] = [];
  for (let element: FakeElement | null = target; element; element = element.parentNode) ancestors.unshift(element);
  for (const element of ancestors) {
    if (element.props.onPointerDownCapture) await page.act(() => element.props.onPointerDownCapture(fakeEvent(element)));
  }
  await page.act(() => target.props.onPointerDown(fakeEvent(target, { pointerId: 1, currentTarget: Object.assign(target, { setPointerCapture() {} }) })));
}

async function type(page: Page, input: FakeElement, value: string) {
  input.focus();
  await page.act(() => input.props.onChange(fakeEvent(input, { currentTarget: { value } })));
}

test("入力の途中でキャンバスの別の要素を押すと、入力した値は編集していた要素に確定する", async () => {
  const committed: [string, string][] = [];
  function Editor() {
    const [selected, setSelected] = useState("a");
    return <>
      <Field key={selected} label="X" aria-label="X" value="0" onCommit={(value) => committed.push([selected, value])} />
      <Canvas design={document(rectangle({ id: "a", name: "A" }), rectangle({ id: "b", name: "B" }))} selectedId={selected} zoom={1} drawTool="select" drawing={null} pen={null}
        onPanPointerDown={noOperation} onPanPointerMove={noOperation} onPanPointerUp={noOperation} onWorldPointerDown={noOperation} onWorldDoubleClick={noOperation} onWorldPointerMove={noOperation} onWorldPointerUp={noOperation} onWorldPointerCancel={noOperation}
        onNodePointerDown={(_, node) => setSelected(node.id)} onResizePointerDown={noOperation} onNodePointerMove={noOperation} onNodePointerUp={noOperation} onImageError={noOperation} />
    </>;
  }
  const page = await mount(() => <Editor />);
  await type(page, page.get("X"), "444");
  await pointerDown(page, page.get("B"));
  assert.deepEqual(committed, [["a", "444"]]);
  assert.equal(page.get("X").props.value, "0");
});

test("グラデーションの色を選んでから別の色の位置を押すと、選んだ色は元の位置に付く", async () => {
  const stops: FillStop[] = [{ position: 0, color: "#aabbcc" }, { position: 1, color: "#aabbcc" }];
  let fill: Fill = { type: "linear", start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, stops };
  const page = await mount(() => <FillEditor fill={fill as LinearFill} onChange={(next) => { fill = next; }} />);
  const color = page.all((element) => element.props.type === "color")[0];
  await type(page, color, "#ff0000");
  await pointerDown(page, page.get("色の位置 100%"));
  await page.update();
  // 欄がまだ確定していなければ、ブラウザが後から起こす blur で、押した位置に付く。
  await page.act(() => color.blur());
  assert.deepEqual((fill as LinearFill).stops.map((stop) => stop.color), ["#ff0000", "#aabbcc"]);
});
