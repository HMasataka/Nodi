import assert from "node:assert/strict";
import { blurPixels } from "../src/document/blur.ts";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNodes } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import type { DocumentNode } from "../src/document/types.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { layerEnvironment } from "../src/export/paintBackdrop.ts";
import { renderFrameSvg } from "../src/export/frameSvg.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { setBlurs } from "../src/document/commands/index.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document as documentOf, ellipse, frame, path, rectangle, success, text } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const markup = (...nodes: DocumentNode[]) => renderToStaticMarkup(<CanvasNodes nodes={nodes} selectedId={null} interaction={canvasInteraction} />);

test("枠の中だけで平均すると、一様な色は端まで変わらない", () => {
  const input = new Uint8ClampedArray(5 * 5 * 4).fill(200).map((value, index) => index % 4 === 3 ? 255 : value);
  assert.deepEqual(blurPixels(input, 5, 5, 3, "inside"), input);
  assert.notDeepEqual(blurPixels(input, 5, 5, 3), input);
});

test("編集画面では、要素の直前に、同じ位置・向き・不透明度と塗りの形の層を置く", () => {
  const shown = markup(rectangle({ id: "glass", name: "ガラス", x: 5, y: 6, width: 40, height: 20, rotation: 30, opacity: 0.5, backdropBlur: 8, shadows: [{ kind: "outer", color: "#000000", offsetX: 0, offsetY: 1, blur: 2, spread: 0 }] }));
  const [layer] = /^<span aria-hidden="true" style="[^"]*"><\/span>(?=<button)/.exec(shown) ?? [];
  assert.match(layer ?? "", /left:5px;top:6px;width:40px;height:20px;pointer-events:none;opacity:0.5;transform:rotate\(30deg\).*backdrop-filter:blur\(8px\).*clip-path:path\(&quot;M/);
  assert.doesNotMatch(layer ?? "", /[^-]filter:url/);
  assert.match(markup(path({ backdropBlur: 2, fillRule: "evenodd" })), /clip-path:path\(evenodd, /);
  assert.doesNotMatch(markup(ellipse({ backdropBlur: 2, isMask: true })), /backdrop-filter/);
});

test("PNG では、後ろを写してぼかし、要素の形の中へ不透明度を掛けて戻す", async () => {
  const steps: unknown[] = [];
  const { environment } = fakeCanvas({
    globalAlpha: 1,
    getImageData: (_x: number, _y: number, width: number, height: number) => { steps.push([width, height]); return { data: new Uint8ClampedArray(width * height * 4) }; },
    clip: (rule: unknown) => { if (rule) steps.push(rule); },
    drawImage() { steps.push(this.globalAlpha); },
  });
  const glass = path({ width: 10, height: 8, opacity: 0.5, fillRule: "evenodd", backdropBlur: 2, style: { fill: null, stroke: null } });
  success(await renderSingleFramePng(frame({ clipContent: false, style: { fill: null, stroke: null }, children: [glass] }), environment));
  assert.deepEqual(steps.slice(0, 4), [1, [10, 8], "evenodd", 0.5]);
});

test("ぼかす背景は、不透明度・ぼかし・影・描画モードのある要素の外側を含まない", () => {
  const { context, environment } = fakeCanvas();
  const ctx = context as unknown as CanvasRenderingContext2D;
  const depth = (node: DocumentNode) => layerEnvironment(ctx, node, { ...environment, beneath: [ctx.canvas] }).beneath?.length;
  assert.equal(depth(frame({})), 2);
  assert.equal(depth(frame({ clipContent: true, grain: { size: 1, amount: 0.2 } })), 2);
  for (const isolated of [{ opacity: 0.5 }, { blur: 1 }, { blendMode: "multiply" as const }, { shadows: [{ kind: "outer" as const, color: "#000000", offsetX: 0, offsetY: 0, blur: 0, spread: 0 }] }]) assert.equal(depth(frame(isolated)), 0);
});

test("MCP・Undo・保存と再読込で保たれ、0で外れ、塗りの形のない要素では拒否する", () => {
  const editor = agentEditor(documentOf(rectangle({ id: "box" }), text({ id: "label" })));
  const request = (id: string, blur: number) => dispatchAgentRequest(editor.api, "set_backdrop_blur", { id, blur });
  assert.equal(responseData(request("box", 12)).backdropBlur, 12);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.deepEqual(undo(editor.history).present.children[0], rectangle({ id: "box" }));
  assert.equal("backdropBlur" in responseData(request("box", 0)), false);
  assert.deepEqual(editor.document.children[0], rectangle({ id: "box" }));
  assert.equal(request("box", -1).ok, false);
  assert.equal(request("label", 4).ok, false);
});

test("全体と背景は、1回の編集で入れ替えられる", () => {
  const design = documentOf(rectangle({ id: "box", blur: 5 }));
  assert.deepEqual(success(setBlurs(design, "box", { blur: 0, backdropBlur: 5 })).children[0], rectangle({ id: "box", backdropBlur: 5 }));
});

test("SVG では、PNG と同じ順に集めたぼかしの画像を要素の下に敷き、要素の形で切り抜く", async () => {
  let made = 0;
  const { canvas, environment } = fakeCanvas({
    globalAlpha: 1,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: () => {},
  });
  Object.assign(canvas, { toDataURL: () => `data:image/png;base64,${made++}` });
  const design = documentOf(frame({ id: "page", children: [
    frame({ id: "outside", width: 60, height: 40, backdropBlur: 4, children: [rectangle({ id: "inside", width: 30, height: 20, backdropBlur: 4 })] }),
    ellipse({ id: "mixed", width: 50, height: 10, opacity: 0.5, blendMode: "multiply", backdropBlur: 4 }),
  ] }));
  const svg = await success(await renderFrameSvg(design, "page", environment)).text();
  const images = [...svg.matchAll(/<image width="(\d+)" height="(\d+)" xlink:href="data:image\/png;base64,(\d)"/g)].map(([, ...values]) => values);
  assert.deepEqual(images, [["60", "40", "0"], ["30", "20", "1"], ["50", "10", "2"]]);
  assert.match(svg, /<g [^>]*opacity="0.5"><g clip-path="url\(#[^)]+\)"><image width="50"[^>]*>(?:<\/g>)+<g style="mix-blend-mode: multiply">/);
});
