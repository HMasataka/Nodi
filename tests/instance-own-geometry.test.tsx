import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { renderSingleFramePng } from "./support/framePng.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import type { Animation, Document, DocumentNode, Shadow } from "../src/document/types.ts";
import { component, document, frame, instance, rectangle, success } from "./support/factories.ts";

const shadow = (offsetX: number): Shadow => ({ kind: "outer", color: "#00000040", offsetX, offsetY: 2, blur: 4, spread: 0 });
const animation = (id: string): Animation => ({ id, name: id, trigger: "load", duration: 300, delay: 0, repeat: 1,
  tracks: [{ property: "opacity", keyframes: [{ time: 0, value: 0, easing: "linear" }, { time: 300, value: 1, easing: "linear" }] }] });

function resolved(root: DocumentNode, own: Parameters<typeof instance>[0]): DocumentNode {
  const design: Document = { ...document(instance(own)), components: [component({ node: root as never })] };
  return resolveDocumentInstances(design).children[0];
}

test("インスタンス自身の回転・不透明度・影・ぼかし・アニメーションを描画に使う", () => {
  const root = resolved(frame({ id: "component-root" }), { rotation: 30, opacity: 0.5, shadows: [shadow(1)], blur: 2, animations: [animation("own")] });
  assert.equal(root.rotation, 30);
  assert.equal(root.opacity, 0.5);
  assert.deepEqual(root.shadows, [shadow(1)]);
  assert.equal(root.blur, 2);
  assert.deepEqual(root.animations.map(({ id }) => id), ["own"]);
});

test("定義のルートの見た目にインスタンス自身の値を重ねる", () => {
  const definitionRoot = frame({ id: "component-root", rotation: 10, opacity: 0.8, shadows: [shadow(9)], blur: 3, animations: [animation("root")] });
  const root = resolved(definitionRoot, { rotation: 20, opacity: 0.5, shadows: [shadow(1)], blur: 4, animations: [animation("own")] });
  assert.equal(root.rotation, 30);
  assert.ok(Math.abs(root.opacity - 0.4) < 1e-9);
  assert.deepEqual(root.shadows, [shadow(1), shadow(9)], "インスタンスの影を前（上）に描く");
  assert.equal(root.blur, 5, "ぼかしを2回掛けた結果と同じ標準偏差");
  assert.deepEqual(root.animations.map(({ id }) => id), ["root", "own"]);
  // 片方の軸だけ裏返すと、定義の回転は逆向きに見える。
  const mirrored = resolved(definitionRoot, { rotation: 20, flipX: true });
  assert.equal(mirrored.rotation, 10);
  assert.equal(mirrored.flipX, true);
});

test("インスタンス自身の自由配置と大きさの決め方を使い、固定のときは定義のルートに従う", () => {
  const hugRoot = frame({ id: "component-root", layoutMode: "vertical", widthConstraint: { mode: "hug" } });
  const absolute = resolved(hugRoot, { layoutPositioning: "absolute", widthConstraint: { mode: "fill", min: 40 } });
  assert.equal(absolute.layoutPositioning, "absolute");
  assert.deepEqual(absolute.widthConstraint, { mode: "fill", min: 40 });
  assert.deepEqual(resolved(hugRoot, {}).widthConstraint, { mode: "hug" }, "作成時の既定（固定）では定義の大きさの決め方を保つ");
});

test("自動レイアウトの中で自由配置にしたインスタンスは並びから外れる", () => {
  const definitionRoot = frame({ id: "component-root", width: 50, height: 20 });
  const design: Document = {
    ...document(frame({ id: "parent", layoutMode: "vertical", gap: 10, children: [
      rectangle({ id: "first", width: 50, height: 20 }),
      instance({ x: 120, y: 70, width: 50, height: 20, layoutPositioning: "absolute" }),
      rectangle({ id: "last", width: 50, height: 20 }),
    ] })),
    components: [component({ node: definitionRoot })],
  };
  const parent = resolveDocumentLayout(resolveDocumentInstances(design)).children[0];
  if (parent.type !== "frame") assert.fail("親がフレームではありません");
  const [, placed, last] = parent.children;
  assert.deepEqual([placed.x, placed.y], [120, 70]);
  assert.equal(last.y, 30, "自由配置のインスタンスは並びの間隔に入らない");
});

test("入れ子のインスタンスへの不透明度の上書きを描画に使う", () => {
  const inner = component({ id: "inner", node: frame({ id: "inner-root" }) });
  const outer = component({ id: "outer", node: frame({ id: "outer-root", children: [instance({ id: "nested", componentRef: "inner" })] }) });
  const design: Document = { ...document(instance({ componentRef: "outer", overrides: { nested: { opacity: 0.25 } } })), components: [inner, outer] };
  const root = resolveDocumentInstances(design).children[0];
  if (root.type !== "frame") assert.fail("ルートがフレームではありません");
  assert.equal(root.children[0].opacity, 0.25);
});

test("編集画面と PNG はインスタンス自身の回転と不透明度で描く", async () => {
  const design: Document = { ...document(frame({ id: "page", children: [instance({ x: 10, y: 20, width: 40, height: 20, rotation: 90, opacity: 0.5 })] })),
    components: [component({ node: frame({ id: "component-root", width: 40, height: 20 }) })] };
  const page = resolveDocumentInstances(design).children[0];
  if (page.type !== "frame") assert.fail("ページがフレームではありません");
  const interaction = { onNodePointerDown: () => {}, onResizePointerDown: () => {}, onNodePointerMove: () => {}, onNodePointerUp: () => {}, onImageError: () => {} };
  const markup = renderToStaticMarkup(<CanvasNode node={page.children[0]} interaction={interaction} />);
  assert.match(markup, /rotate\(90deg\)/);
  assert.match(markup, /opacity:\s*0\.5/);

  const calls: unknown[][] = [];
  const alphas: number[] = [];
  const ctx = new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (key === "measureText") return (value: string) => ({ width: value.length * 8 });
      if (key === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (key === "getImageData") return (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height });
      if (key === "createLinearGradient" || key === "createRadialGradient") return () => ({ addColorStop: () => {} });
      return (...args: unknown[]) => { calls.push([key, ...args]); };
    },
    set(target, key: string, value) { if (key === "globalAlpha") alphas.push(value as number); target[key] = value; return true; },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"], { type: "image/png" })) };
  ctx.canvas = canvas;
  const pageNode = design.children[0];
  if (pageNode.type !== "frame") assert.fail("ページがフレームではありません");
  success(await renderSingleFramePng(pageNode, { createCanvas: () => canvas as unknown as HTMLCanvasElement, loadImage: async () => ({}) as HTMLImageElement }, { components: design.components }));
  assert.ok(calls.some(([method, angle]) => method === "rotate" && angle === Math.PI / 2), "PNG で回転していません");
  assert.ok(alphas.some((alpha) => Math.abs(alpha - 0.5) < 1e-9), "PNG で不透明度を掛けていません");
});
