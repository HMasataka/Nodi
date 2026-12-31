import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";

import type { Document } from "../src/document/types.ts";
import { InteractionsSection } from "../src/pages/editor/components/organisms/Inspector/InteractionsSection.tsx";
import { PreviewStage } from "../src/pages/editor/components/organisms/PreviewStage/PreviewStage.tsx";
import { component, document, frame, instance, nodeOf, rectangle, success } from "./support/factories.ts";
import { fakeEvent, mount } from "./support/mount.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const state = (value: string) => ({ type: "variant" as const, values: { 状態: value } });

beforeEach(() => { vi.stubGlobal("requestAnimationFrame", () => 1); vi.stubGlobal("cancelAnimationFrame", () => {}); });

/** 押すたびに「切」と「入」が替わり、重ねると「強調」になるスイッチを2つと、それを中に持つカードを置く。つまみの不透明度で状態を見分ける。 */
function design(): Document {
  const toggle = component({ id: "toggle", properties: [{ name: "状態", values: ["切", "入", "強調"] }],
    node: frame({ id: "toggle-root", interactions: { hover: state("強調"), click: state("入") }, children: [rectangle({ id: "knob", name: "つまみ", opacity: 0.1, width: 10 })] }),
    variants: [{ values: { 状態: "切" }, overrides: {} }, { values: { 状態: "入" }, overrides: { "toggle-root": { interactions: { click: state("切") } }, knob: { opacity: 0.5 } } }, { values: { 状態: "強調" }, overrides: { knob: { opacity: 0.9 } } }] });
  const card = component({ id: "card", node: frame({ id: "card-root", children: [instance({ id: "inner", name: "中のスイッチ", componentRef: "toggle" })] }) });
  return { ...document(frame({ id: "page", name: "画面", children: [
    instance({ id: "first", name: "1つ目", componentRef: "toggle", overrides: { knob: { width: 40 } } }), instance({ id: "second", name: "2つ目", componentRef: "toggle" }),
    instance({ id: "card-a", componentRef: "card" }), instance({ id: "card-b", componentRef: "card" }),
  ] }), rectangle({ id: "outside" })), components: [toggle, card] };
}

async function openPreview() {
  const doc = design();
  const original = structuredClone(doc);
  const view = await mount(() => <PreviewStage design={doc} frame={nodeOf(doc.children[0], "frame")} onClose={() => {}} />);
  const labelled = (label: string) => view.all(({ props }) => props["aria-label"] === label);
  const on = (label: string, handler: "onPointerEnter" | "onPointerLeave" | "onClick", index = 0) => view.act(() => labelled(label)[index].props[handler](fakeEvent(labelled(label)[index])));
  return { on, knobs: () => labelled("つまみ").map(({ props }) => props.style.opacity), widths: () => labelled("つまみ").map(({ props }) => props.style.width), unchanged: () => assert.deepEqual(doc, original) };
}

test("押すとそのインスタンスの状態だけが切り替わり、切り替えた後の状態の指定が効く。上書きは引き継ぎ、文書は変わらない", async () => {
  const { on, knobs, widths, unchanged } = await openPreview();
  assert.deepEqual(knobs(), [0.1, 0.1, 0.1, 0.1]);
  await on("つまみ", "onClick");
  assert.deepEqual([knobs(), widths()], [[0.5, 0.1, 0.1, 0.1], [40, 10, 10, 10]]);
  await on("1つ目", "onClick");
  assert.deepEqual(knobs(), [0.1, 0.1, 0.1, 0.1]);
  await on("中のスイッチ", "onClick", 1);
  assert.deepEqual(knobs(), [0.1, 0.1, 0.1, 0.5]);
  unchanged();
});

test("重ねている間だけ状態が切り替わり、離すと押して切り替えた状態に戻る", async () => {
  const { on, knobs } = await openPreview();
  await on("2つ目", "onPointerEnter");
  assert.deepEqual(knobs(), [0.1, 0.9, 0.1, 0.1]);
  await on("2つ目", "onClick");
  assert.deepEqual(knobs(), [0.1, 0.5, 0.1, 0.1], "重ねたまま押しても、切り替わった状態が見える");
  await on("2つ目", "onPointerLeave");
  assert.deepEqual(knobs(), [0.1, 0.5, 0.1, 0.1]);
  await on("2つ目", "onPointerEnter");
  await on("画面", "onPointerLeave");
  assert.deepEqual(knobs(), [0.1, 0.5, 0.1, 0.1], "画面から出たら、重ねた切り替えは残らない");
});

test("プロパティで、組み合わせを持つコンポーネントにだけ状態を選べる", async () => {
  const doc = design();
  const [toggle] = doc.components;
  const changes: unknown[] = [];
  const open = async (props: Pick<Parameters<typeof InteractionsSection>[0], "node" | "editing">) => {
    const view = await mount(() => <InteractionsSection {...props} components={doc.components} onInteractions={(patch) => { changes.push(patch); }} />);
    return view.all((element) => element.tagName === "select").map((select) => {
      const options = select.childNodes.map((option) => option.textContent);
      return { options, chosen: options[Number(select.props.value)], choose: (label: string) => select.props.onChange({ currentTarget: { value: String(options.indexOf(label)) } }) };
    });
  };
  const [hover, click] = await open({ node: instance({ componentRef: "toggle", interactions: { hover: { type: "none" } } }), editing: false });
  assert.deepEqual([hover.options, hover.chosen, click.options, click.chosen], [["定義のまま", "なし", "切", "入", "強調"], "なし", ["定義のまま", "なし", "切", "入", "強調", "前の画面に戻る"], "定義のまま"]);
  hover.choose("入");
  hover.choose("定義のまま");
  const [childHover] = await open({ node: nodeOf(toggle.node, "frame").children[0], editing: true });
  assert.deepEqual(childHover.options, ["なし", "切", "入", "強調"]);
  childHover.choose("強調");
  assert.deepEqual(changes, [{ hover: state("入") }, { hover: null }, { hover: state("強調") }]);
  assert.equal((await open({ node: rectangle(), editing: false })).length, 1);
  assert.deepEqual(success(parseDocument(success(serializeDocument(doc)))), doc);
});
