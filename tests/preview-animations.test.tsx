import assert from "node:assert/strict";
import { test, vi } from "vitest";

import type { Animation, AnimationTrigger } from "../src/document/types.ts";
import { component, document, frame, instance, rectangle } from "./support/factories.ts";
import { type FakeElement, fakeEvent, mount } from "./support/mount.ts";
import { PreviewStage, resolvePreviewFrame } from "../src/pages/editor/components/organisms/PreviewStage/PreviewStage.tsx";

// 100ms かけて不透明度を 0 から 1 にする。
const fadeIn = (trigger: AnimationTrigger): Animation => ({ id: `${trigger}-fade`, name: "フェード", trigger, duration: 100, delay: 0, repeat: 1,
  tracks: [{ property: "opacity", keyframes: [{ time: 0, value: 0, easing: "linear" }, { time: 100, value: 1, easing: "linear" }] }] });

async function openPreview(page: ReturnType<typeof frame>, components: ReturnType<typeof component>[] = []) {
  let clock = 0;
  let tick: ((now: number) => void) | null = null;
  vi.stubGlobal("requestAnimationFrame", (callback: (now: number) => void) => { tick = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { tick = null; });
  const design = { ...document(page), components };
  const original = structuredClone(design);
  const view = await mount(() => <PreviewStage design={design} frame={page} onClose={() => {}} />);
  const advance = async (time: number) => {
    // 動き始めの1回目は、時刻の基準を決めるだけで進まない。
    for (const step of [0, time]) await view.act(() => { clock += step; const run = tick; tick = null; run?.(clock); });
  };
  const labelled = (label: string) => view.all((element) => element.props["aria-label"] === label);
  const on = (element: FakeElement, handler: "onPointerEnter" | "onPointerLeave" | "onClick") => view.act(() => element.props[handler](fakeEvent(element)));
  const opacities = (label: string) => labelled(label).map((element) => element.props.style.opacity ?? 1);
  return { advance, labelled, on, opacities, isRunning: () => tick !== null, unchanged: () => assert.deepEqual(design, original) };
}

test("開くと読み込み時の動きを再生し、終わったら時刻を止める", async () => {
  const preview = await openPreview(frame({ children: [rectangle({ name: "箱", opacity: 0.8, animations: [fadeIn("load")] })] }));
  assert.deepEqual(preview.opacities("箱"), [0]);
  await preview.advance(50);
  assert.deepEqual(preview.opacities("箱"), [0.5]);
  await preview.advance(60);
  assert.deepEqual(preview.opacities("箱"), [1]);
  assert.equal(preview.isRunning(), false);
  preview.unchanged();
});

test("重ねた要素のホバーの動きを頭から再生し、離すと元に戻す。同じコンポーネントのほかのインスタンスは動かない", async () => {
  const button = component({ id: "button", node: frame({ id: "button-root", children: [rectangle({ id: "mark", name: "印", opacity: 0.8, animations: [fadeIn("hover")] })] }) });
  const preview = await openPreview(frame({ children: [
    instance({ id: "first", name: "1つ目", componentRef: "button", animations: [fadeIn("hover")] }), instance({ id: "second", name: "2つ目", componentRef: "button" }),
  ] }), [button]);
  assert.deepEqual(preview.opacities("印"), [0.8, 0.8]);
  await preview.on(preview.labelled("1つ目")[0], "onPointerEnter");
  await preview.on(preview.labelled("印")[0], "onPointerEnter");
  await preview.advance(50);
  assert.deepEqual([preview.opacities("1つ目"), preview.opacities("印")], [[0.5], [0.5, 0.8]]);
  await preview.on(preview.labelled("印")[0], "onPointerLeave");
  assert.deepEqual([preview.opacities("1つ目"), preview.opacities("印")], [[0.5], [0.8, 0.8]]);
  preview.unchanged();
});

test("中の要素を押すと外側の要素のクリックの動きも始まり、押し直すと頭から再生する", async () => {
  const preview = await openPreview(frame({ children: [frame({ id: "button", name: "ボタン", animations: [fadeIn("click")], children: [rectangle({ id: "label", name: "文字" })] })] }));
  const [label] = preview.labelled("文字");
  await preview.on(label, "onClick");
  await preview.advance(200);
  assert.deepEqual(preview.opacities("ボタン"), [1]);
  await preview.on(label, "onClick");
  await preview.advance(30);
  assert.deepEqual(preview.opacities("ボタン"), [0.3]);
});

test("プレビューのフレームは、インスタンスを中身に置き換え、外側のフレームのテーマを引き継ぐ", () => {
  const inner = frame({ id: "inner", children: [instance({ id: "badge", componentRef: "badge-definition" })] });
  const design = { ...document(frame({ id: "outer", theme: "Dark", children: [inner] })), themes: ["Light", "Dark"],
    components: [component({ id: "badge-definition", node: frame({ id: "badge-root", children: [rectangle({ id: "dot" })] }) })] };
  const resolved = resolvePreviewFrame(design, inner, 100);
  assert.equal(resolved.theme, "Dark");
  const [badge] = resolved.children;
  assert.deepEqual(badge.type === "frame" && [badge.id, badge.children[0].id], ["inner/badge", "inner/badge/dot"]);
});
