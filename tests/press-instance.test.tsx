import assert from "node:assert/strict";
import { test } from "vitest";

import { Canvas } from "../src/pages/editor/components/organisms/Canvas/Canvas.tsx";
import { canvasProps } from "./support/handlers.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { selectableIds } from "../src/pages/editor/selection.ts";
import { component, document, frame, instance, rectangle } from "./support/factories.ts";
import { type FakeElement, fakeEvent, mount } from "./support/mount.ts";

test("インスタンスの中の要素を押すと外側のインスタンスを選び、slot に入れた要素は直接選ぶ", async () => {
  const inner = component({ id: "badge", node: frame({ id: "badge-root", children: [rectangle({ id: "badge-mark", name: "札の印" })] }) });
  const card = component({ id: "card", node: frame({ id: "card-root", children: [
    rectangle({ id: "card-box", name: "箱" }), instance({ id: "card-badge", componentRef: "badge" }),
    frame({ id: "card-slot", name: "差し込み口", slot: true, children: [] }),
  ] }) });
  const design = { ...document(
    frame({ id: "page", children: [
      instance({ id: "first", name: "1つ目", componentRef: "card" }),
      instance({ id: "second", name: "2つ目", componentRef: "card", slots: { "card-slot": [rectangle({ id: "filled", name: "中身" })] } }),
      rectangle({ id: "plain", name: "普通の要素" }),
    ] }),
  ), components: [inner, card] };
  const pressed: string[] = [];
  const page = await mount(() => <Canvas {...canvasProps} design={resolveDocumentInstances(design)} selectable={selectableIds(design)}
    onNodePointerDown={(_event, node) => { pressed.push(node.id); }} />);
  const press = (element: FakeElement) => page.act(() => element.props.onPointerDown(fakeEvent(element)));
  const labelled = (label: string) => page.all((element) => element.props["aria-label"] === label);
  for (const label of ["箱", "札の印", "差し込み口"]) for (const element of labelled(label)) await press(element);
  assert.deepEqual(pressed, ["first", "second", "first", "second", "first", "second"]);
  pressed.length = 0;
  for (const label of ["1つ目", "中身", "普通の要素"]) await press(labelled(label)[0]);
  assert.deepEqual(pressed, ["first", "filled", "plain"]);
});
