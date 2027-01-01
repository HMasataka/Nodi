import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test, vi } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import type { TextNode } from "../src/document/types.ts";
import { underlineBox } from "../src/rendering/textLayout.ts";
import { frame, nodeOf, success, text } from "./support/factories.ts";

const label = (fontSize: number, more: Partial<TextNode["style"]> = {}) => nodeOf(text({ id: "label", width: 200, height: 80, content: "gy", marks: [{ start: 0, end: 2, underline: true, fontSize }], style: { fontSize: 16, lineHeight: 1, color: "#112233", ...more } }), "text");

test("下線の太さと位置は、WebKit が描く線と同じになる", () => {
  // 左から、文字サイズ・基準線・線の上端・太さ。上端と太さは WKWebView に描いた線を測った値。
  for (const [fontSize, baseline, y, height] of [[12, 19.4, 20, 1], [16, 23.2, 24, 1], [20, 27.5, 28, 2], [32, 39.4, 40, 2], [40, 47.5, 49, 3], [48, 55.6, 57, 3]]) {
    assert.deepEqual(underlineBox(baseline, fontSize), { y, height }, `${fontSize}px`);
  }
});

test("PNG の下線は、装飾の範囲の文字サイズに合わせた太さで引く", async () => {
  const drawn: number[][] = [];
  const { environment } = fakeCanvas({ measureText: (value: string) => ({ width: value.length * 10, fontBoundingBoxAscent: 24, fontBoundingBoxDescent: 8 }),
    fillRect: (...values: number[]) => { drawn.push(values); } });
  success(await renderSingleFramePng(frame({ width: 300, height: 100, style: { fill: null, stroke: null }, children: [label(48), label(12)] }), environment));
  assert.deepEqual(drawn.map(([, , width, height]) => [width, height]), [[20, 3], [20, 1]]);
});

test("編集画面の下線は、文字の下端で途切れず、グラデーションの文字でも同じ太さになる", () => {
  const { canvas } = fakeCanvas();
  vi.stubGlobal("document", { createElement: () => canvas });
  try {
    const markup = (node: TextNode) => renderToStaticMarkup(<CanvasNode node={node} selectedId={null} interaction={canvasInteraction} />);
    assert.match(markup(label(48)), /text-decoration-skip-ink:none/);
    const gradient = { type: "linear" as const, start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, stops: [{ position: 0, color: "#000000" }, { position: 1, color: "#ff0000" }] };
    assert.match(markup(label(48, { color: gradient })), /<rect[^>]*height="3"/);
  } finally {
    vi.unstubAllGlobals();
  }
});
