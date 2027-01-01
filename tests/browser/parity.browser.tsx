import "../../src/App.css";

import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { page } from "vitest/browser";
import { assert, test } from "vitest";

import { browserEnvironment } from "../../src/export/renderEnvironment.ts";
import { canvasInteraction } from "../support/handlers.ts";
import { CanvasNodes } from "../../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { createLayoutMeasure } from "../../src/rendering/textLayout.ts";
import type { DocumentNode } from "../../src/document/types.ts";
import { renderFramePng } from "../../src/export/framePng.ts";
import { resolveDocumentLayout } from "../../src/document/layout.ts";
import { corners, document as documentOf, ellipse, frame, icon, path, rectangle, success, text } from "../support/factories.ts";

const WIDTH = 240;
const HEIGHT = 120;
/** 縁のにじみ方は描き方で変わるので、これより薄い画素は範囲に数えない（白からの差、0〜255）。 */
const VISIBLE = 48;

interface Drawn { left: number; top: number; right: number; bottom: number; ink: number }

/** 白い地に描かれた範囲と、濃さの合計。 */
async function measure(source: string): Promise<Drawn> {
  const image = await browserEnvironment.loadImage(source);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, WIDTH, HEIGHT);
  const { data } = context.getImageData(0, 0, WIDTH, HEIGHT);
  const drawn = { left: WIDTH, top: HEIGHT, right: 0, bottom: 0, ink: 0 };
  for (let index = 0; index < WIDTH * HEIGHT; index += 1) {
    const darkness = 255 - (data[index * 4] + data[index * 4 + 1] + data[index * 4 + 2]) / 3;
    drawn.ink += darkness;
    if (darkness < VISIBLE) continue;
    const [x, y] = [index % WIDTH, Math.floor(index / WIDTH)];
    drawn.left = Math.min(drawn.left, x);
    drawn.right = Math.max(drawn.right, x + 1);
    drawn.top = Math.min(drawn.top, y);
    drawn.bottom = Math.max(drawn.bottom, y + 1);
  }
  return drawn;
}

async function drawBoth(children: DocumentNode[]): Promise<{ editor: Drawn; png: Drawn }> {
  const design = documentOf(frame({ id: "root", width: WIDTH, height: HEIGHT, style: { fill: "#ffffff", stroke: null }, children }));
  const layoutMeasure = createLayoutMeasure(document.createElement("canvas").getContext("2d")!);
  const holder = document.createElement("div");
  holder.className = "canvas-world";
  holder.style.cssText = `position:absolute;inset:0 auto auto 0;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;background:#fff`;
  document.body.append(holder);
  const root = createRoot(holder);
  flushSync(() => root.render(<CanvasNodes nodes={resolveDocumentLayout(design, { measure: layoutMeasure }).children} selectedId={null} interaction={canvasInteraction} />));
  try {
    const shot = await page.elementLocator(holder).screenshot({ save: false });
    const editor = await measure(`data:image/png;base64,${shot}`);
    const url = URL.createObjectURL(success(await renderFramePng(design, "root", browserEnvironment)));
    const png = await measure(url);
    URL.revokeObjectURL(url);
    return { editor, png };
  } finally {
    root.unmount();
    holder.remove();
  }
}

const shadow = { kind: "outer" as const, color: "#000000aa", offsetX: 6, offsetY: 8, blur: 6, spread: 0 };
const box = { x: 60, y: 25, width: 120, height: 60 };
const plain = { fill: "#3355cc", stroke: null };
const label = (content: string, values: object = {}, style: object = {}) => text({ id: "label", x: 10, y: 5, width: 220, height: 110, content, ...values, style: { fontSize: 20, ...style } });

const CASES: Record<string, DocumentNode[]> = {
  "文字": [label("編集画面 Text\n2行目")],
  "小さい文字": [label("小さい本文 body text", {}, { fontSize: 12 })],
  "太字の中央揃え": [label("中央 Center", {}, { fontWeight: 700, textAlign: "center" })],
  "行高と字間": [label("行高\n字間", {}, { lineHeight: 2, letterSpacing: 4 })],
  "縦書き": [label("縦書き、ABC。", {}, { writingMode: "vertical" })],
  "大きな文字の下線": [label("下線 gy", { marks: [{ start: 0, end: 5, underline: true }] }, { fontSize: 48 })],
  "取り消し線": [label("取り消し", { marks: [{ start: 0, end: 4, strikethrough: true }] }, { fontSize: 32 })],
  "ルビ": [label("漢字です", { marks: [{ start: 0, end: 2, ruby: "かんじ" }] }, { fontSize: 28 })],
  "縁取りの文字": [label("縁取り", {}, { fontSize: 40, color: "#ffffff", stroke: { color: "#224488", width: 3 } })],
  "角丸と線": [rectangle({ id: "box", ...box, style: { fill: "#ffcc33", stroke: { color: "#cc2200", width: 6 }, cornerRadii: corners(20) } })],
  "楕円の影": [ellipse({ id: "box", ...box, shadows: [shadow], style: plain })],
  "ぼかし": [rectangle({ id: "box", ...box, blur: 4, style: plain })],
  "回転・反転・傾斜": [rectangle({ id: "box", ...box, rotation: 15, flipX: true, skewX: 20, style: { ...plain, cornerRadii: { ...corners(0), topLeft: 30 } } })],
  "マスク": [ellipse({ id: "mask", ...box, isMask: true }), rectangle({ id: "box", x: 0, y: 0, width: 130, height: HEIGHT, style: plain })],
  "はみ出しを隠すフレーム": [frame({ id: "panel", ...box, clipContent: true, style: { fill: "#dddddd", stroke: null }, children: [rectangle({ id: "box", x: 70, y: 30, width: 90, height: 60, rotation: 20, style: plain })] })],
  "パス": [path({ id: "box", ...box })],
  "アイコン": [icon({ id: "box", x: 80, y: 20, width: 80, height: 80 })],
};

for (const [name, nodes] of Object.entries(CASES)) {
  test(`編集画面と PNG で、描いた範囲と濃さが同じになる: ${name}`, async () => {
    const { editor, png } = await drawBoth(nodes);
    const message = JSON.stringify({ editor, png });
    assert.ok(editor.ink > 0, "編集画面に何も描かれていません");
    for (const side of ["left", "top", "right", "bottom"] as const) assert.ok(Math.abs(editor[side] - png[side]) <= 1, `${side}: ${message}`);
    assert.ok(Math.abs(png.ink / editor.ink - 1) < 0.05, `濃さ ${(png.ink / editor.ink).toFixed(3)}: ${message}`);
  });
}
