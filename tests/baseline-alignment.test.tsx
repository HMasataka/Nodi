import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { createLayoutMeasure } from "../src/rendering/textLayout.ts";
import type { DocumentNode } from "../src/document/types.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { FrameLayoutEditor } from "../src/pages/editor/components/molecules/FrameLayoutEditor/FrameLayoutEditor.tsx";
import { noOperation } from "./support/handlers.ts";
import { renderFramePng } from "../src/export/framePng.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { document, frame, nodeOf, rectangle, success, text } from "./support/factories.ts";

/** 1文字の幅を 8px、上と下の高さを文字サイズの 0.8 倍と 0.2 倍として測る描画先。 */
function canvasOf(drawn: number[] = []) {
  let top = 0;
  const tops: number[] = [];
  const context: Record<string, any> = {
    font: "",
    save: () => { tops.push(top); },
    restore: () => { top = tops.pop()!; },
    translate: (_x: number, y: number) => { top += y; },
    measureText: (value: string) => {
      const size = Number(context.font.match(/(\d+)px/)[1]);
      return { width: value.length * 8, fontBoundingBoxAscent: size * 0.8, fontBoundingBoxDescent: size * 0.2 };
    },
    fillText: (_value: string, _x: number, y: number) => { drawn.push(top + y); },
  };
  const { environment } = fakeCanvas(context);
  return { environment, measure: createLayoutMeasure(context as unknown as CanvasRenderingContext2D) };
}

const label = (id: string, fontSize: number, content = id) => text({ id, width: 80, content, style: { fontSize, lineHeight: 1 }, heightConstraint: { mode: "hug" } });
const row = (children: DocumentNode[], fields = {}) => frame({ id: "row", width: 400, height: 100, padding: 10, layoutMode: "horizontal", alignItems: "baseline", children, ...fields });
const resolve = (node: DocumentNode) => nodeOf(resolveDocumentLayout(document(node), { measure: canvasOf().measure }).children[0], "frame");

test("大きさの違う文字をベースラインでそろえ、PNG でも同じ高さに描く", async () => {
  const children = [label("small", 10), label("large", 40), label("lines", 20, "one\ntwo")];
  // ベースラインは上端から 2 + 文字サイズ × 0.8。一番低い large（34）にそろえる。
  assert.deepEqual(resolve(row(children)).children.map(({ y }) => y), [34, 10, 26]);
  const drawn: number[] = [];
  success(await renderFramePng(document(row(children)), "row", canvasOf(drawn).environment));
  assert.deepEqual(drawn, [44, 44, 44, 64]);
});

test("文字を持たない子は下端、文字のあるフレームは最初の行でそろえ、内容に合わせる高さに収める", () => {
  const stack = frame({ id: "stack", width: 80, height: 60, layoutMode: "vertical", padding: 4, children: [rectangle({ id: "mark", width: 10, height: 10 }), label("title", 10), label("body", 20)] });
  const free = frame({ id: "free", width: 80, height: 50, children: [{ ...label("lower", 10), y: 30 }, { ...label("upper", 10), y: 5 }] });
  const box = rectangle({ id: "box", width: 20, height: 30 });
  const resolved = resolve(row([label("large", 40), stack, free, box], { heightConstraint: { mode: "hug" } }));
  // 基準は large の 34、stack の 4 + 10 + 10 = 24、free の 5 + 10 = 15、box の 30。
  assert.deepEqual(resolved.children.map(({ y }) => y), [10, 20, 29, 14]);
  // 一番低い stack の下端（20 + 60）に、下の余白 10 を足す。
  assert.equal(resolved.height, 90);
});

test("枠の高さまで伸ばす子は始点に置き、縦並びでは始点にそろえる", () => {
  const fill = rectangle({ id: "fill", width: 20, heightConstraint: { mode: "fill" } });
  const resolved = resolve(row([label("small", 10), fill]));
  assert.deepEqual(resolved.children.map(({ y, height }) => [y, height]), [[10, 14], [10, 80]]);
  assert.deepEqual(resolve(row([label("small", 10)], { layoutMode: "vertical" })).children.map(({ x }) => x), [10]);
});

test("揃えの「文字」は横並びだけに出し、縦並びでは始点を選んだ状態にする", () => {
  const checked = (layoutMode: "horizontal" | "vertical") => {
    const markup = renderToStaticMarkup(<FrameLayoutEditor node={frame({ layoutMode, alignItems: "baseline" })} onChange={noOperation} />);
    return [...markup.matchAll(/aria-checked="true"[^>]*>([^<]+)</g)].map(([, name]) => name);
  };
  assert.deepEqual(checked("horizontal"), ["横", "文字", "始点"]);
  assert.deepEqual(checked("vertical"), ["縦", "始点", "始点"]);
});
