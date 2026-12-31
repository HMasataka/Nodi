import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { setShadows } from "../src/document/commands/index.ts";
import type { Shadow } from "../src/document/types.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { commit, createHistory, redo, undo } from "../src/document/history.ts";
import { document, ellipse, frame, image, rectangle, success, text } from "./support/factories.ts";
import { innerShadowAlpha, outerShadowAlpha, spreadAlpha, tintAlpha } from "../src/rendering/shadowPixels.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const drop: Shadow = { kind: "outer", color: "#11223380", offsetX: 4, offsetY: -3, blur: 8, spread: 0 };
const glow: Shadow = { kind: "outer", color: "#ff000066", offsetX: 0, offsetY: 0, blur: 0, spread: 2 };
const inset: Shadow = { kind: "inner", color: "#000000", offsetX: 0, offsetY: 2, blur: 4, spread: 1 };

test("影を複数・内側・広がりつきで保存し、外側と広がり 0 は書かない。不正な影は編集でも読み込みでも断る", () => {
  const original = document(frame({ children: [rectangle(), ellipse(), image(), text()] }));
  assert.doesNotMatch(success(serializeDocument(original)), /"shadows"/);
  let styled = original;
  for (const id of ["frame", "rectangle", "ellipse", "image", "text"]) styled = success(setShadows(styled, id, [drop, glow, inset]));
  const json = success(serializeDocument(styled));
  assert.deepEqual(JSON.parse(json).children[0].shadows, [
    { color: "#11223380", offsetX: 4, offsetY: -3, blur: 8 },
    { color: "#ff000066", offsetX: 0, offsetY: 0, blur: 0, spread: 2 },
    { kind: "inner", color: "#000000", offsetX: 0, offsetY: 2, blur: 4, spread: 1 },
  ]);
  assert.deepEqual(success(parseDocument(json)), styled);
  assert.deepEqual(undo(commit(createHistory(original), styled)).present, original);
  assert.deepEqual(redo(undo(commit(createHistory(original), styled))).present, styled);
  assert.equal(success(setShadows(styled, "rectangle", [{ ...drop }, { ...glow }, { ...inset }])), styled);
  assert.deepEqual(success(setShadows(styled, "rectangle", [])).children[0].type, "frame");
  for (const invalid of [{ ...drop, color: "red" }, { ...drop, blur: -1 }, { ...drop, offsetX: Infinity }, { ...drop, kind: "middle" }, { ...drop, spread: Number.NaN }]) {
    assert.equal(setShadows(original, "frame", [invalid as Shadow]).type, "Failure", JSON.stringify(invalid));
  }
  const wire = JSON.parse(json);
  wire.children[0].shadows = [{ ...wire.children[0].shadows[0], kind: "outer" }];
  assert.equal(parseDocument(JSON.stringify(wire)).type, "Failure", "外側は kind を書かない");
});

test("MCP で影をまとめて置き換え、kind と spread は省略できる", () => {
  const editor = agentEditor(document(frame()));
  const { api } = editor;
  const result = responseData(dispatchAgentRequest(api, "set_shadows", { id: "frame", shadows: [{ color: "#00000080", offsetX: 0, offsetY: 4, blur: 8 }, { kind: "inner", color: "#ffffff", offsetX: 0, offsetY: 1, blur: 0, spread: 1 }] }));
  assert.deepEqual(result.shadows, [{ kind: "outer", color: "#00000080", offsetX: 0, offsetY: 4, blur: 8, spread: 0 }, { kind: "inner", color: "#ffffff", offsetX: 0, offsetY: 1, blur: 0, spread: 1 }]);
  assert.equal(dispatchAgentRequest(api, "set_shadows", { id: "frame", shadows: [] }).ok, true);
  assert.deepEqual(editor.document.children[0].shadows, []);
  assert.equal(dispatchAgentRequest(api, "set_shadows", { id: "frame", shadows: [{ color: "#000000", offsetX: 0, offsetY: 0, blur: -1 }] }).ok, false);
});

// 5×5 の中央に 1 画素だけ不透明な形。
function dot(size = 5): Float32Array {
  const alpha = new Float32Array(size * size);
  alpha[Math.floor(size / 2) * size + Math.floor(size / 2)] = 1;
  return alpha;
}

test("PNG の影の形：外側は広げてからぼかし、内側は形の中だけに落ち、ずらした向きの反対側が濃くなる", () => {
  assert.deepEqual([...spreadAlpha(dot(), 5, 5, 1)].map((value) => value), [0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0]);
  assert.equal(spreadAlpha(spreadAlpha(dot(), 5, 5, 1), 5, 5, -1)[12], 1);
  const blurred = outerShadowAlpha(dot(9), 9, 9, 1, 0);
  assert.ok(blurred[40] < 1 && blurred[39] > 0 && Math.abs(blurred.reduce((sum, value) => sum + value, 0) - 1) < 0.01);

  // 4×4 の正方形（6×6 の中）に、下へずらした内側の影。上の縁の内側に影が落ち、形の外には出ない。
  const square = new Float32Array(36);
  for (let y = 1; y <= 4; y += 1) for (let x = 1; x <= 4; x += 1) square[y * 6 + x] = 1;
  const inner = innerShadowAlpha(square, 6, 6, 0, 1, 0, 0);
  assert.deepEqual([inner[1 * 6 + 2], inner[2 * 6 + 2], inner[4 * 6 + 2]], [1, 0, 0]);
  assert.equal(inner[0], 0);
  const spreadInner = innerShadowAlpha(square, 6, 6, 0, 0, 0, 1);
  assert.deepEqual([spreadInner[1 * 6 + 1], spreadInner[2 * 6 + 2]], [1, 0]);
  assert.deepEqual([...tintAlpha(new Float32Array([0.5]), "#ff000080")], [255, 0, 0, 64]);
});

test("編集画面は影を SVG のフィルターで描き、外側を下・内側を上に、前の影ほど上に重ねる", () => {
  const node = rectangle({ id: "card", blur: 2, opacity: 0.5, shadows: [drop, glow, inset] });
  const markup = renderToStaticMarkup(<CanvasNode node={node} selectedId={null} interaction={canvasInteraction} />);
  const id = /<filter id="([^"]+)"/.exec(markup)?.[1];
  assert.ok(id);
  assert.match(markup, new RegExp(`filter:blur\\(2px\\) url\\(#${id}\\)`));
  assert.match(markup, /opacity:0.5/);
  assert.match(markup, /color-interpolation-filters="sRGB"/);
  assert.match(markup, /<feMorphology in="SourceAlpha" operator="dilate" radius="2"/);
  assert.match(markup, /<feFuncA type="table" tableValues="1 0"/);
  assert.match(markup, /<feGaussianBlur in="[^"]+" stdDeviation="4"/);
  assert.match(markup, /<feFlood flood-color="rgb\(17, 34, 51\)" flood-opacity="0.50196/);
  const merge = [...markup.matchAll(/<feMergeNode in="([^"]+)"/g)].map(([, value]) => value.replace(id, ""));
  assert.deepEqual(merge, ["-1", "-0", "SourceGraphic", "-2"]);
  assert.doesNotMatch(renderToStaticMarkup(<CanvasNode node={rectangle()} selectedId={null} interaction={canvasInteraction} />), /<filter/);
});

test("PNG は影を要素とは別に作り、外側の影・要素・内側の影の順に重ねてから不透明度を一度だけ掛ける", async () => {
  const calls: { canvas: number; kind: string; alpha?: number; color?: string }[] = [];
  let nextId = 0;
  function createCanvas(): HTMLCanvasElement {
    const id = ++nextId;
    const canvas = { width: 0, height: 0 } as HTMLCanvasElement;
    const stack: number[] = [];
    let lastPut = "";
    const ctx = {
      canvas, globalAlpha: 1, filter: "none", fillStyle: "", strokeStyle: "",
      save() { stack.push(this.globalAlpha); }, restore() { this.globalAlpha = stack.pop()!; },
      translate() {}, rotate() {}, setTransform() {}, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      beginPath() {}, rect() {}, clip() {}, moveTo() {}, lineTo() {}, ellipse() {}, closePath() {}, arc() {}, bezierCurveTo() {},
      fill() { calls.push({ canvas: id, kind: "fill" }); }, stroke() {},
      fillText() {}, measureText: () => ({ width: 12 }),
      getImageData(_x: number, _y: number, width: number, height: number) {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let y = 20; y < 30; y += 1) for (let x = 20; x < 30; x += 1) data[(y * width + x) * 4 + 3] = 255;
        return { data };
      },
      createImageData(width: number, height: number) { return { data: new Uint8ClampedArray(width * height * 4) }; },
      putImageData(image: { data: Uint8ClampedArray }) {
        const index = image.data.findIndex((value, position) => position % 4 === 3 && value > 0);
        lastPut = index < 0 ? "" : `${image.data[index - 3]},${image.data[index - 2]},${image.data[index - 1]}`;
      },
      drawImage(source: { getContext(): { lastPut(): string } }) { calls.push({ canvas: id, kind: "draw", alpha: this.globalAlpha, color: source.getContext().lastPut() }); },
      lastPut: () => lastPut,
    };
    Object.assign(canvas, { getContext: () => ctx, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"])) });
    return canvas;
  }
  const card = rectangle({ id: "card", x: 10, y: 10, width: 10, height: 10, opacity: 0.5,
    shadows: [{ ...drop, color: "#0000ff" }, { ...glow, color: "#ff0000" }, { ...inset, color: "#00ff00" }] });
  success(await renderSingleFramePng(frame({ width: 40, height: 40, style: { fill: null }, children: [card] }), { createCanvas, loadImage: async () => ({ naturalWidth: 1, naturalHeight: 1 }) as HTMLImageElement }));
  // 2: 要素だけを描いたキャンバス、3: 影と要素を重ねるキャンバス、4〜: 影の形。
  const group = calls.filter((call) => call.canvas === 3 && call.kind === "draw").map((call) => call.color);
  assert.deepEqual(group, ["255,0,0", "0,0,255", "", "0,255,0"], "後ろの外側の影から順に、要素、内側の影");
  assert.ok(calls.some((call) => call.canvas === 1 && call.kind === "draw" && call.alpha === 0.5));
});

test("ぼかした影は、平均の幅が偶数でも奇数でも上下左右に同じ濃さで広がる", () => {
  for (const sigma of [1, 1.5, 4]) {
    const size = 41;
    const blurred = outerShadowAlpha(dot(size), size, size, sigma, 0);
    const middle = (size - 1) / 2;
    for (const distance of [1, 2, 5]) {
      const [left, right, up, down] = [[-distance, 0], [distance, 0], [0, -distance], [0, distance]].map(([dx, dy]) => blurred[(middle + dy) * size + middle + dx]);
      for (const other of [right, up, down]) assert.ok(Math.abs(left - other) < 1e-6, `標準偏差 ${sigma}、距離 ${distance}: ${left} と ${other}`);
    }
  }
});
