import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";

import { PreviewStage } from "../src/pages/editor/components/organisms/PreviewStage/PreviewStage.tsx";
import { renderToStaticMarkup } from "react-dom/server";
import type { Animation, FrameNode } from "../src/document/types.ts";
import { document, frame, rectangle } from "./support/factories.ts";
import { type FakeElement, mount } from "./support/mount.ts";

beforeEach(() => { vi.stubGlobal("requestAnimationFrame", () => 1); vi.stubGlobal("cancelAnimationFrame", () => {}); });

const fade: Animation = { id: "fade", name: "フェード", trigger: "scroll", duration: 1000, delay: 0, repeat: 1,
  tracks: [{ property: "opacity", keyframes: [{ time: 0, value: 0, easing: "linear" }, { time: 1000, value: 1, easing: "linear" }] }] };
const page: FrameNode = frame({ id: "page", width: 390, height: 2000, children: [rectangle({ name: "箱", opacity: 0.7, animations: [fade] })] });

test("高さを指定しなければフレーム全体を描き、スクロール連動の動きは当てない", () => {
  const markup = renderToStaticMarkup(<PreviewStage design={document(page)} frame={page} onClose={() => {}} />);
  assert.match(markup, /class="preview-artboard" style="width:390px;height:2000px"/);
  assert.match(markup, /class="preview-screen"/);
  assert.match(markup, /placeholder="全体"[^>]*value=""|value=""[^>]*placeholder="全体"/);
});

test("高さを指定すると枠の中でスクロールし、動きがその進み具合に合う。空欄に戻すと全体の表示に戻る", async () => {
  const design = document(page);
  const original = structuredClone(design);
  const view = await mount(() => <PreviewStage design={design} frame={page} onClose={() => {}} />);
  const find = (match: (element: FakeElement) => boolean) => view.all(match)[0];
  const artboard = () => find(({ props }) => props.className === "preview-artboard");
  const screen = () => find(({ props }) => props.className?.startsWith("preview-screen"));
  const opacity = () => view.get("箱").props.style.opacity;
  const enterHeight = async (value: string) => {
    const field = () => find(({ props }) => props.placeholder === "全体");
    await view.act(() => field().props.onFocus?.({ currentTarget: field(), target: field() }));
    await view.act(() => field().props.onChange({ currentTarget: { value }, target: { value } }));
    await view.act(() => field().props.onBlur({ currentTarget: { value }, target: { value } }));
  };
  const scroll = (scrollTop: number, clientHeight = 844) => view.act(() => screen().props.onScroll({ currentTarget: { scrollTop, scrollHeight: 2000, clientHeight } }));
  assert.equal(opacity(), 0.7);
  await enterHeight("844");
  assert.deepEqual([artboard().props.style.height, screen().props.className, opacity()], [844, "preview-screen is-scrollable", 0]);
  await scroll(578);
  assert.equal(opacity(), 0.5);
  await scroll(0, 2000);
  assert.equal(opacity(), 0);
  await enterHeight("");
  assert.deepEqual([artboard().props.style.height, screen().props.className, opacity()], [2000, "preview-screen", 0.7]);
  assert.deepEqual(design, original);
});
