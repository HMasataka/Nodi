import assert from "node:assert/strict";
import { test } from "vitest";

import type { Document } from "../src/document/types.ts";
import { renderFramePng } from "../src/export/framePng.ts";
import { document, failure, frame, paletteColor, rectangle, success, text } from "./support/factories.ts";

// 書き出した PNG の大きさと、描いた文字の書体・塗った色を記録する。
function recorder() {
  const fonts: string[] = [];
  const fills: string[] = [];
  const ctx = new Proxy({ letterSpacing: "0px", measureText: (value: string) => ({ width: value.length * 8 }) } as Record<string | symbol, unknown>, {
    get: (target, key) => key in target ? target[key]
      : key === "fill" ? () => { fills.push(String(target.fillStyle)); }
        : key === "fillText" ? () => { fonts.push(String(target.font)); }
          : () => ({ addColorStop() {} }),
    set: (target, key, value) => { target[key] = value; return true; },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"], { type: "image/png" })) };
  const environment = { createCanvas: () => canvas as unknown as HTMLCanvasElement, loadImage: async () => ({}) as HTMLImageElement };
  return { canvas, environment, fills, fonts };
}

test("PNG の文字の大きさは、フレームのテーマでの変数の値になる", async () => {
  const design: Document = {
    ...document(frame({ id: "screen", theme: "large", children: [text({ style: { fontSize: 12 }, variableRefs: { fontSize: "size" } })] })),
    themes: ["normal", "large"],
    variables: [{ id: "size", name: "文字", type: "number", value: 12, themes: { large: 20 } }],
  };
  const { environment, fonts } = recorder();
  success(await renderFramePng(design, "screen", environment));
  assert.equal(fonts.length, 1);
  assert.match(fonts[0], / 20px /);
});

test("内容に合わせて伸びるフレームの PNG は、解決後の高さまで描く", async () => {
  const design = document(frame({ id: "screen", width: 100, height: 50, layoutMode: "vertical", heightConstraint: { mode: "hug" },
    children: [rectangle({ width: 100, height: 200 })] }));
  const { canvas, environment } = recorder();
  success(await renderFramePng(design, "screen", environment));
  assert.deepEqual([canvas.width, canvas.height], [100, 200]);
});

test("親の中のフレームの PNG は、親のテーマの色と親の並びで決まる大きさになる", async () => {
  const background = { type: "palette" as const, id: "background" };
  const design: Document = {
    ...document(frame({ id: "page", width: 400, height: 300, theme: "dark", layoutMode: "vertical", children: [
      frame({ id: "card", width: 100, height: 80, widthConstraint: { mode: "fill" }, style: { fill: background, stroke: null } }),
    ] })),
    themes: ["light", "dark"],
    palette: [paletteColor({ id: "background", color: "#ffffff", themes: { dark: "#111111" } })],
  };
  const { canvas, environment, fills } = recorder();
  success(await renderFramePng(design, "card", environment));
  assert.deepEqual(fills, ["#111111"]);
  assert.deepEqual([canvas.width, canvas.height], [400, 80]);
});

test("文書にない要素やフレームでない要素は PNG に書き出さない", async () => {
  const design = document(rectangle({ id: "box" }));
  assert.match((failure(await renderFramePng(design, "missing", recorder().environment)) as Error).message, /見つかりません/);
  assert.match((failure(await renderFramePng(design, "box", recorder().environment)) as Error).message, /フレームではありません/);
});
