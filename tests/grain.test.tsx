import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNodes } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import type { DocumentNode } from "../src/document/types.ts";
import { grainPixels } from "../src/rendering/grain.ts";
import { nextEffect } from "../src/pages/editor/components/molecules/EffectsEditor/EffectsEditor.tsx";
import { renderSingleFramePng } from "./support/framePng.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { component, document, frame, instance, nodeOf, rectangle, success, text } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const grain = { size: 2, amount: 0.5 };
const alphas = (pixels: Uint8ClampedArray) => pixels.filter((_, index) => index % 4 === 3);

test("粒は同じ設定ならいつも同じ模様になり、濃さで上限が決まる。明るい粒と暗い粒は重ならない", () => {
  const both = grainPixels(grain, "both");
  // 覚えておく数を超えて作り直しても、同じ模様になる。
  for (let index = 0; index < 20; index++) grainPixels({ size: 60, amount: (index + 1) / 100 }, "both");
  const again = grainPixels(grain, "both");
  assert.notEqual(again, both);
  assert.deepEqual(again, both);
  assert.ok(Math.max(...alphas(both).subarray(0, 60000)) <= 127);
  const [dark, light] = [alphas(grainPixels(grain, "dark")), alphas(grainPixels(grain, "light"))];
  const counts = [dark, light].map((values) => values.reduce((sum, value) => sum + (value > 0 ? 1 : 0), 0) / values.length);
  assert.ok(counts.every((ratio) => ratio > 0.4 && ratio < 0.6), "明暗がほぼ半分ずつになる");
  assert.ok(dark.every((value, index) => value === 0 || light[index] === 0));
});

test("編集画面は、枠を塗りつぶす要素には模様を1枚重ね、それ以外は形を写して切り抜く", () => {
  const markup = (node: DocumentNode) => renderToStaticMarkup(<CanvasNodes nodes={[node]} selectedId={null} interaction={canvasInteraction} />);
  const overlays = (node: DocumentNode) => [...markup(node).matchAll(/class="canvas-grain"/g)].length;
  assert.equal(overlays(frame({ grain, style: { fill: "#ffffff" } })), 1);
  assert.equal(overlays(frame({ grain, style: { fill: "#ffffff80" } })), 2);
  assert.equal(overlays(frame({ grain, style: { fill: null } })), 2);
  assert.equal(overlays(rectangle()), 0);
  const label = markup(text({ grain, x: 30, content: "かすれ" }));
  assert.match(label, /class="canvas-grain" aria-hidden="true" inert="" style="inset:-256px;[^"]*filter:brightness\(0\)/);
  assert.equal([...label.matchAll(/<button/g)].length, 1, "写しはボタンにしない");
});

test("PNG は、描いた要素の形に切り抜いた粒を、ぼかしと影より先に重ねる", async () => {
  const calls: string[] = [];
  let nextId = 0;
  function createCanvas() {
    const id = ++nextId;
    const canvas = { id, width: 0, height: 0 };
    const context: Record<string, any> = { globalCompositeOperation: "source-over",
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }), createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      getImageData: (_x: number, _y: number, width: number, height: number) => { calls.push(`${id}: ぼかし`); return { data: new Uint8ClampedArray(width * height * 4) }; },
      createPattern: (tile: { id: number }) => `模様 ${tile.id}`, fillRect() { calls.push(`${id}: ${this.fillStyle}`); },
      drawImage(source: { id: number }) { calls.push(`${id}: ← ${source.id} ${this.globalCompositeOperation}`); } };
    context.canvas = canvas;
    const proxy = new Proxy(context, { get: (target, name) => name in target ? target[name as string] : () => {} });
    return Object.assign(canvas, { getContext: () => proxy, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"])) }) as unknown as HTMLCanvasElement;
  }
  success(await renderSingleFramePng(frame({ width: 20, height: 20, children: [rectangle({ grain, blur: 1, width: 10, height: 10 })] }), { createCanvas, loadImage: async () => ({}) as HTMLImageElement }));
  assert.deepEqual(calls, ["4: 模様 3", "4: ← 2 destination-in", "2: ← 4 source-over", "2: ぼかし", "1: ← 2 source-over"]);
});

test("インスタンスは自身の指定を使い、なければ定義のルートの指定を使う。上書きは null で外せる", () => {
  const definition = component({ id: "definition", node: frame({ id: "root", grain, children: [rectangle({ id: "ink", grain })] }) });
  const resolve = (values: Parameters<typeof instance>[0]) => nodeOf(resolveDocumentInstances({ ...document(instance({ componentRef: "definition", ...values })), components: [definition] }).children[0], "frame");
  assert.deepEqual(resolve({}).grain, grain);
  assert.deepEqual(resolve({ grain: { size: 4, amount: 1 } }).grain, { size: 4, amount: 1 });
  assert.equal(resolve({ overrides: { ink: { grain: null } } }).children[0].grain, undefined);
});

test("プロパティの＋で足せて、MCP の set_grain、Undo、保存・再読込でも保たれる", () => {
  assert.ok(nextEffect({ shadows: [rectangleShadow], blur: 1 }).grain);
  const editor = agentEditor(document(rectangle({ id: "ink" })));
  const request = (value: object | null) => dispatchAgentRequest(editor.api, "set_grain", { id: "ink", grain: value });
  assert.deepEqual(responseData(request(grain)).grain, grain);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal(undo(editor.history).present.children[0].grain, undefined);
  assert.equal(responseData(request(null)).grain, undefined);
  for (const invalid of [{ size: 0.1, amount: 0.5 }, { size: 65, amount: 0.5 }, { size: 1, amount: 0 }, { size: 1, amount: 1.1 }]) assert.equal(request(invalid).ok, false);
});
const rectangleShadow = { kind: "outer" as const, color: "#000000", offsetX: 0, offsetY: 0, blur: 0, spread: 0 };
