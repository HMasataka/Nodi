import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test, vi } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNodes } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { ColorResolverContext } from "../src/pages/editor/colorContext.ts";
import { createColorResolver } from "../src/document/colorRef.ts";
import { createLayoutMeasure } from "../src/rendering/textLayout.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { renderFramePng } from "../src/export/framePng.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { component, document, frame, instance, paletteColor, rectangle, success, text } from "./support/factories.ts";
import type { Document, TextNode } from "../src/document/types.ts";
import { type PathCommand, pathToString } from "../src/document/shapePath.ts";

const background = { type: "palette" as const, id: "background" };
const ink = { type: "palette" as const, id: "ink" };
// 1 要素ぶんの描画。位置は親の中での値、塗りは「形 色」、文字は「大きさ 色 本文」で表す。
interface Drawn { position: [number, number]; fills: string[]; box?: [number, number]; font?: string; text: string }


function sample(): Document {
  const badge = component({ id: "badge", node: frame({ id: "badge-root", width: 90, height: 30, layoutMode: "horizontal", padding: 6, gap: 4,
    widthConstraint: { mode: "hug" }, heightConstraint: { mode: "hug" }, style: { fill: ink, stroke: null }, variableRefs: { cornerRadius: "radius" }, children: [
      rectangle({ id: "badge-mark", width: 10, height: 10, style: { fill: background, stroke: null } }),
      text({ id: "badge-label", width: 60, height: 24, content: "badge", style: { color: background }, variableRefs: { fontSize: "size" } }),
    ] }) });
  return {
    ...document(frame({ id: "page", x: 40, y: 20, width: 500, height: 400, theme: "dark", layoutMode: "vertical", padding: 16, gap: 10, children: [
      rectangle({ id: "header", width: 100, height: 30 }),
      frame({ id: "card", x: 5, y: 5, width: 120, height: 40, layoutMode: "vertical", padding: 12, gap: 8, widthConstraint: { mode: "fill" }, heightConstraint: { mode: "hug" },
        style: { fill: background, stroke: null }, children: [
          text({ id: "title", width: 100, height: 40, content: "title title title title title title title title title", heightConstraint: { mode: "hug" }, style: { color: ink }, widthConstraint: { mode: "fill" }, variableRefs: { fontSize: "size" } }),
          rectangle({ id: "bar", width: 40, height: 60, widthConstraint: { mode: "fill" }, style: { fill: ink, stroke: null }, variableRefs: { cornerRadius: "radius" } }),
          instance({ id: "badge-1", componentRef: "badge", overrides: { "badge-label": { content: "override" } } }),
          frame({ id: "island", width: 80, height: 40, theme: "light", style: { fill: background, stroke: null }, children: [
            text({ id: "island-label", x: 4, y: 6, width: 60, height: 24, content: "island", style: { color: ink }, variableRefs: { fontSize: "size" } }),
          ] }),
        ] }),
    ] })),
    themes: ["light", "dark"],
    palette: [paletteColor({ id: "background", name: "地", color: "#ffffff", themes: { dark: "#111111" } }), paletteColor({ id: "ink", name: "文字", color: "#222222", themes: { dark: "#eeeeee" } })],
    variables: [{ id: "size", name: "文字", type: "number", value: 12, themes: { dark: 20 } }, { id: "radius", name: "角丸", type: "number", value: 2, themes: { dark: 9 } }],
    components: [badge],
  };
}
/** 編集画面が描く要素を、`frameId` のフレームから後ろへ順に読み取る。`frameId` は文書の最後の枝に置く。 */
function drawnOnCanvas(design: Document, frameId: string, measure: ReturnType<typeof createLayoutMeasure>): Drawn[] {
  const resolved = resolveDocumentLayout(resolveDocumentInstances(design), { measure });
  const markup = renderToStaticMarkup(<ColorResolverContext.Provider value={createColorResolver(design.palette)}>
    <CanvasNodes nodes={resolved.children} selectedId={null} interaction={canvasInteraction} />
  </ColorResolverContext.Provider>);
  return markup.slice(markup.indexOf(`data-frame-id="${frameId}"`)).split(/(?=style="left:)/).slice(1).map((element) => {
    const [, left, top, width, height] = element.match(/^style="left:([^p]+)px;top:([^p]+)px;width:([^p]+)px;height:([^p]+)px/)!.map(Number);
    const fontSize = element.match(/;font-size:(\d+)px;color:(#\w+)/);
    return {
      position: [left, top], fills: [...element.matchAll(/<path d="([^"]+)" fill="(#\w+)"/g)].map(([, shape, color]) => `${shape} ${color}`),
      ...(fontSize ? { box: [width, height], font: `${fontSize[1]} ${fontSize[2]}` } : {}),
      text: [...element.matchAll(/<span class="canvas-text-line"[^>]*>([^<]*)</g)].map(([, line]) => line).join("").replaceAll(" ", ""),
    };
  });
}

/** PNG の描画の呼び出しを、編集画面と同じ形の一覧にして記録する。 */
function pngRecorder() {
  const drawn: Drawn[] = [];
  let shape: PathCommand[] = [];
  const last = () => drawn[drawn.length - 1];
  const context = {
    font: "", fillStyle: "",
    translate: (x: number, y: number) => { drawn.push({ position: [x, y], fills: [], text: "" }); },
    beginPath: () => { shape = []; },
    moveTo: (x: number, y: number) => { shape.push({ kind: "move", x, y }); },
    lineTo: (x: number, y: number) => { shape.push({ kind: "line", x, y }); },
    ellipse: (cx: number, cy: number, rx: number, ry: number, rotation: number, startAngle: number, endAngle: number, counterclockwise = false) => {
      shape.push({ kind: "arc", cx, cy, rx, ry, rotation, startAngle, endAngle, counterclockwise });
    },
    closePath: () => { shape.push({ kind: "close" }); },
    fill: () => { last().fills.push(`${pathToString(shape)} ${context.fillStyle}`); },
    rect: (_x: number, _y: number, width: number, height: number) => { if (drawn.length > 0) last().box = [width, height]; },
    fillText: (value: string) => {
      last().font = `${context.font.match(/(\d+)px/)?.[1]} ${context.fillStyle}`;
      last().text += value.replaceAll(" ", "");
    },
  };
  const { canvas, environment } = fakeCanvas(context);
  return { canvas, drawn, environment, measure: createLayoutMeasure(context as unknown as CanvasRenderingContext2D) };
}

for (const [frameId, label] of [["page", "最上位のフレーム"], ["card", "親のテーマと並びを受けるフレーム"], ["island", "親と違うテーマのフレーム"]]) {
  test(`PNG と編集画面は、${label}の寸法・色・文字を同じ値で描く`, async () => {
    const design = sample();
    const { canvas, drawn, environment, measure } = pngRecorder();
    const [root, ...rest] = drawnOnCanvas(design, frameId, measure);
    success(await renderFramePng(design, frameId, environment));
    // 書き出すフレーム自身は、PNG の左上に置く。
    assert.deepEqual(drawn, [{ ...root, position: [0, 0] }, ...rest]);
    assert.ok(root.fills[0].startsWith(`M 0 0 L ${canvas.width} 0 L ${canvas.width} ${canvas.height} `), "画像の大きさは編集画面のフレームと同じ");
  });
}

/** 編集画面が描く文字の断片を、行ごとに「太さ 大きさ 書体 色 本文」で表す。 */
function fragmentsOnCanvas(node: TextNode): string[][] {
  const markup = renderToStaticMarkup(<CanvasNodes nodes={[node]} selectedId={null} interaction={canvasInteraction} />).replaceAll("&quot;", "'");
  const styleOf = (css: string) => Object.fromEntries(css.split(";").map((declaration) => declaration.split(/:(.*)/)));
  const base = styleOf(markup.match(/class="canvas-text[^"]*"[^>]*style="([^"]*)"/)?.[1] ?? markup.match(/style="([^"]*)"/)![1]);
  return markup.split(/<span class="canvas-text-line"[^>]*>/).slice(1).map((line) =>
    [...line.matchAll(/<span style="([^"]*)">([^<]*)|(?:^|<\/span>)([^<]+)/g)].map(([, css, marked, plain]) => {
      const style = { ...base, ...(css ? styleOf(css) : {}) };
      return `${style["font-weight"]} ${style["font-size"]} ${style["font-family"]} ${style.color} ${marked ?? plain}`;
    }));
}

test("PNG と編集画面は、装飾のある行とない行が混ざった文字を同じ書体と色で描く", async () => {
  const node = text({ id: "text", width: 300, height: 200, content: "plain code\nplain\nred\nplain", style: { color: "#222222" },
    marks: [{ start: 6, end: 10, code: true }, { start: 17, end: 20, color: "#cc0000", fontWeight: 700 }] });
  const drawn: string[] = [];
  const context: Record<string, any> = { fillText: (value: string) => { drawn.push(`${context.font.replaceAll('"', "'")} ${context.fillStyle} ${value}`); } };
  const { canvas, environment } = fakeCanvas(context);
  vi.stubGlobal("document", { createElement: () => canvas });
  const shown = fragmentsOnCanvas(node);
  vi.unstubAllGlobals();
  success(await renderSingleFramePng(frame({ width: 300, height: 200, children: [node] }), environment));
  assert.equal(shown.length, 4);
  assert.deepEqual(drawn, shown.flat());
});
