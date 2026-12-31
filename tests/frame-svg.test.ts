import assert from "node:assert/strict";
import { test } from "vitest";

import { fakeCanvas } from "./support/fakeCanvas.ts";
import { renderFrameSvg } from "../src/export/frameSvg.ts";
import { createDefinitions, svgElement } from "../src/export/svgMarkup.ts";
import { document, ellipse, failure, frame, image, note, rectangle, success, text } from "./support/factories.ts";
import type { Document, DocumentNode, EmbeddedFont } from "../src/document/types.ts";

/** 描いた命令に関係なく、決まった画像を返す Canvas。文字は 1 文字 8px で測る。 */
function environment() {
  const { canvas, environment: base } = fakeCanvas({ createImageData: () => ({ data: new Uint8ClampedArray(512 * 512 * 4) }) });
  Object.assign(canvas, { toDataURL: () => "data:image/png;base64,cmFzdGVy" });
  return base;
}
async function svgOf(children: DocumentNode[], resources: Partial<Document> = {}, moment = {}): Promise<string> {
  const design = { ...document(frame({ id: "page", x: 40, y: 20, style: { fill: "#ffffff", stroke: null }, children })), ...resources };
  const blob = success(await renderFrameSvg(design, "page", environment(), moment));
  assert.equal(blob.type, "image/svg+xml");
  return blob.text();
}
const outer = { kind: "outer" as const, offsetX: 3, offsetY: 4, blur: 8, spread: 0, color: "#00000080" };

test("文字は文字のまま残し、記号を XML として正しく書く", async () => {
  const svg = await svgOf([text({ content: '<A & "B">\u0007', style: { fontSize: 20, color: "#11223380" } })]);
  assert.match(svg, /<svg [^>]*width="300" height="200" viewBox="0 0 300 200"/);
  assert.match(svg, /<text [^>]*font-size="20"[^>]*fill="#112233" fill-opacity="0.502"[^>]*>&lt;A &amp; &quot;B&quot;&gt;<\/text>/);
});

test("中央と右にそろえた文字は、測った幅から左端の位置を決める", async () => {
  const at = async (textAlign: "center" | "right") => (await svgOf([text({ width: 200, content: "abcd", style: { textAlign } })])).match(/<text x="([^"]+)"/)?.[1];
  assert.equal(await at("center"), "84");
  assert.equal(Number(await at("right")) > 150, true);
});

test("使っている埋め込みフォントだけを含める", async () => {
  const font = (id: string, family: string): EmbeddedFont => ({ id, family, weight: [400, 700], style: "normal", source: `data:font/woff2;base64,${id}` });
  const svg = await svgOf([text({ style: { fontFamily: "Used" } })], { fonts: [font("dXNlZA==", "Used"), font("b3RoZXI=", "Other")] });
  assert.match(svg, /@font-face \{ font-family: &quot;Nodi Embedded Used&quot;; font-weight: 400 700; font-style: normal; src: url\(&quot;data:font\/woff2;base64,dXNlZA==/);
  assert.doesNotMatch(svg, /b3RoZXI=/);
});

test("同じ画像は1回だけ含め、色調整はフィルターにする", async () => {
  const style = { filters: { brightness: 1, contrast: 2, saturate: 1, grayscale: 0, sepia: 0, hueRotate: 0 } };
  const svg = await svgOf([image({ id: "a", style }), image({ id: "b", x: 120, style })]);
  assert.equal(svg.split("data:image/png;base64,aGVsbG8=").length, 2);
  assert.equal(svg.match(/<use /g)?.length, 2);
  assert.match(svg, /<feColorMatrix type="matrix" values="2 0 0 0 -0.5 0 2 0 0 -0.5 0 0 2 0 -0.5 0 0 0 1 0"\/>/);
});

test("影は写しから別に描き、外側の影を下、内側の影を上に重ねる", async () => {
  const svg = await svgOf([rectangle({ blur: 2, shadows: [outer, { ...outer, kind: "inner", spread: 2 }] })]);
  assert.match(svg, /<g filter="[^"]+"><use xlink:href="#(nodi-page-\d+)"\/><\/g><g id="\1"><g filter="[^"]+">.*<\/g><\/g><g filter="[^"]+"><use xlink:href="#\1"\/><\/g>/);
  assert.match(svg, /<feGaussianBlur stdDeviation="2"\/>/);
  assert.match(svg, /<feMorphology in="SourceAlpha" operator="erode" radius="2"/, "内側の影を広げるのは、形を縮めるのと同じ");
  assert.match(svg, /flood-color="#000000" flood-opacity="0.502"/);
});

test("混ぜて描く要素は、切り抜く枠の外側で混ぜる", async () => {
  const svg = await svgOf([rectangle({ id: "back" }), ellipse({ id: "mixed", blendMode: "multiply" })]);
  assert.match(svg, /isolation: isolate/);
  assert.match(svg, /<g style="mix-blend-mode: multiply"><g clip-path="[^"]+"><g>/);
});

test("マスクは後ろの要素を切り抜き、文字のマスクは白い文字にする", async () => {
  const svg = await svgOf([text({ id: "mask", isMask: true, content: "M", style: { color: "#ff0000" } }), rectangle({ id: "inside" })]);
  assert.match(svg, /<mask id="[^"]+"[^>]*>.*fill="#ffffff"[^>]*>M<\/text>/);
  assert.doesNotMatch(svg, /#ff0000/);
  assert.match(await svgOf([ellipse({ isMask: true }), rectangle({ id: "inside" })]), /<g clip-path="[^"]+"><g><path/);
});

test("円錐グラデーションと粒は、画像にして含める", async () => {
  const fill = { type: "conic" as const, center: { x: 0.5, y: 0.5 }, angle: 0, stops: [{ position: 0, color: "#ff0000" }, { position: 1, color: "#0000ff" }] };
  assert.match(await svgOf([rectangle({ style: { fill } })]), /<image [^>]*xlink:href="data:image\/png;base64,cmFzdGVy"/);
  assert.match(await svgOf([rectangle({ grain: { size: 2, amount: 0.5 } })]), /<pattern .*<image .*<rect [^>]*fill="url\(#[^"]+" mask="url/);
});

test("アニメーションの時点、親のテーマ、書き出すメモを反映し、隠した要素は出さない", async () => {
  const moving = rectangle({ id: "moving", animations: [{ id: "a", name: "移動", trigger: "load", duration: 1000, delay: 0, repeat: 1,
    tracks: [{ property: "x", keyframes: [{ time: 0, value: 0, easing: "linear" }, { time: 1000, value: 100, easing: "linear" }] }] }] });
  assert.match(await svgOf([moving], {}, { timeMs: 500 }), /translate\(50 0\)/);
  assert.doesNotMatch(await svgOf([text({ content: "隠す", visible: false })]), /隠す/);
  const inner = frame({ id: "inner", x: 10, y: 10, style: { fill: { type: "palette", id: "ground" }, stroke: null } });
  const design: Document = { ...document(frame({ id: "outer", theme: "dark", children: [inner] }), note({ x: 20, y: 20, content: "伝言", exportable: true })), themes: ["dark"],
    palette: [{ id: "ground", name: "地", color: "#ffffff", themes: { dark: "#101010" } }] };
  const svg = await success(await renderFrameSvg(design, "inner", environment())).text();
  assert.match(svg, /#101010/);
  assert.match(svg, /伝言/);
});

test("同じ内容の定義を1つにまとめ、フレームがないときや画像を読めないときは失敗にする", async () => {
  const definitions = createDefinitions("p");
  const clip = (width: number) => definitions.define((id) => svgElement("clipPath", { id }, svgElement("rect", { width })));
  assert.deepEqual([clip(1), clip(2), clip(1)], ["p-1", "p-2", "p-1"]);
  assert.match(failure(await renderFrameSvg(document(rectangle({ id: "box" })), "box", environment())).message, /フレームではありません/);
  const broken = { ...environment(), loadImage: () => Promise.reject(new Error("壊れています")) };
  assert.match(failure(await renderFrameSvg(document(frame({ id: "page", children: [image()] })), "page", broken)).message, /SVG を生成できません: 壊れています/);
});
