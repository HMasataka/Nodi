import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { createAgentApi } from "../src/agent/api.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { StrokeEditor } from "../src/pages/editor/components/molecules/StrokeEditor/StrokeEditor.tsx";
import { bindVariable, setFrameStyle, setInstanceOverride, setNodeStyle } from "../src/document/commands/index.ts";
import { component, corners, document, ellipse, failure, frame, instance, path, rectangle, success } from "./support/factories.ts";
import type { DocumentNode, Stroke } from "../src/document/types.ts";
import { overrideValueIssues, parseDocument, serializeDocument } from "../src/persistence/format.ts";

const dashed: Stroke = { color: "#112233", width: 2, dash: [4, 2] };
const noop = () => {};
const interaction = { onNodePointerDown: noop, onResizePointerDown: noop, onNodePointerMove: noop, onNodePointerUp: noop, onImageError: noop };

function wireOf(node: DocumentNode) {
  return { version: 1, children: [JSON.parse(success(serializeDocument(document(node)))).children[0]] };
}

test("破線を保存して再読込し、省略した線は実線のまま保存する", () => {
  const original = document(
    rectangle({ id: "r", style: { stroke: dashed } }), ellipse({ id: "e", style: { stroke: { ...dashed, dash: [3] } } }),
    frame({ id: "f", style: { stroke: { ...dashed, dash: [1, 2, 3] } } }), path({ id: "p", style: { stroke: dashed } }),
    rectangle({ id: "solid", style: { stroke: { color: "#000000", width: 1 } } }),
  );
  const saved = success(serializeDocument(original));
  assert.deepEqual(success(parseDocument(saved)), original);
  const wire = JSON.parse(saved);
  assert.deepEqual(wire.children.map((child: { style: { stroke: Stroke } }) => child.style.stroke.dash), [[4, 2], [3], [1, 2, 3], [4, 2], undefined]);
  assert.equal("dash" in wire.children[4].style.stroke, false);
});

test("長さが空・9個以上・負・有限でない・すべて 0 の破線と、辺ごとの線の破線を読み込みとコマンドで拒否する", () => {
  const base = rectangle({ id: "r", style: { cornerRadii: corners(0) } });
  for (const dash of [[], [1, 1, 1, 1, 1, 1, 1, 1, 1], [4, -1], [0, 0], ["4", 2]]) {
    const wire = wireOf(base);
    wire.children[0].style.stroke = { color: "#000000", width: 1, dash };
    assert.equal(parseDocument(JSON.stringify(wire)).type, "Failure", JSON.stringify(dash));
    assert.equal(setNodeStyle(document(base), "r", { stroke: { color: "#000000", width: 1, dash: dash as number[] } }).type, "Failure", JSON.stringify(dash));
  }
  assert.equal(setNodeStyle(document(base), "r", { stroke: { color: "#000000", width: 1, dash: [Infinity, 1] } }).type, "Failure");
  const wire = wireOf(base);
  wire.children[0].style.border = { top: { color: "#000000", width: 1, dash: [4, 2] } };
  assert.equal(parseDocument(JSON.stringify(wire)).type, "Failure");
  assert.equal(setNodeStyle(document(base), "r", { border: { top: { color: "#000000", width: 1, dash: [4, 2] } as never } }).type, "Failure");
});

test("矩形・楕円・パス・フレームの線をコマンドで破線にし、太さの変数の参照を残す", () => {
  let doc = { ...document(rectangle({ id: "r" }), ellipse({ id: "e" }), path({ id: "p" }), frame({ id: "f" })),
    variables: [{ id: "vr_line", name: "Line", type: "number" as const, value: 3 }] };
  doc = success(bindVariable(doc, "r", "strokeWidth", "vr_line"));
  for (const id of ["r", "e", "p"]) doc = success(setNodeStyle(doc, id, { stroke: { color: "#112233", width: 3, dash: [4, 2] } }));
  doc = success(setFrameStyle(doc, "f", { stroke: dashed }));
  assert.deepEqual(doc.children.map((child) => "style" in child && "stroke" in child.style ? child.style.stroke?.dash : null), [[4, 2], [4, 2], [4, 2], [4, 2]]);
  assert.deepEqual(doc.children[0].variableRefs, { strokeWidth: "vr_line" });
});

test("インスタンスの上書きで線を破線にし、不正な破線はエラーにする", () => {
  const card = component({ id: "cp_card", node: frame({ id: "card", children: [rectangle({ id: "zone", style: { stroke: { color: "#000000", width: 1 } } })] }) });
  const doc = { ...document(instance({ id: "use", componentRef: "cp_card" })), components: [card] };
  const updated = success(setInstanceOverride(doc, "use", "zone", { style: { stroke: dashed } }, overrideValueIssues));
  const resolved = resolveDocumentInstances(updated).children[0];
  const zone = resolved.type === "frame" ? resolved.children[0] : null;
  assert.deepEqual(zone?.type === "rectangle" ? zone.style.stroke : null, dashed);
  assert.deepEqual(success(parseDocument(success(serializeDocument(updated)))), updated);
  assert.match(failure(setInstanceOverride(doc, "use", "zone", { style: { stroke: { ...dashed, dash: [0, 0] } } }, overrideValueIssues)).message, /0/);
});

test("編集画面は stroke-dasharray、PNG は setLineDash で同じ並びを使い、実線では並びを付けない", async () => {
  const root = frame({ width: 40, height: 20, style: { fill: null, stroke: { color: "#000000", width: 1 } }, children: [
    rectangle({ id: "r", width: 20, height: 10, style: { fill: null, stroke: dashed, cornerRadii: corners(0) } }),
  ] });
  const svg = renderToStaticMarkup(<CanvasNode node={root} selectedId={null} interaction={interaction} />);
  assert.equal(svg.match(/stroke-dasharray="4 2"/g)?.length, 1);
  const dashes: number[][] = [];
  let current: number[] = [];
  const ctx = {
    save() {}, restore() {}, translate() {}, clip() {}, rect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, bezierCurveTo() {},
    fillStyle: "", fill() {}, strokeStyle: "", lineWidth: 0,
    setLineDash(segments: number[]) { current = segments; },
    stroke() { dashes.push(current); },
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"])) };
  success(await renderSingleFramePng(root, { createCanvas: () => canvas as unknown as HTMLCanvasElement, loadImage: async () => ({}) as HTMLImageElement }));
  assert.deepEqual(dashes, [[], [4, 2]]);
  assert.deepEqual(current, [], "破線を描いたあとに実線へ戻していません");
});

test("MCP で線を破線にして要素の情報に返し、不正な破線はエラーにする", () => {
  let current = document(rectangle({ id: "r" }), frame({ id: "f" }));
  const api = createAgentApi({ getDocument: () => current, getHistory: () => ({}) as never, getSelectedId: () => null, apply: (updated) => { current = updated; } });
  assert.equal(dispatchAgentRequest(api, "set_shape_style", { id: "r", stroke: dashed }).ok, true);
  assert.equal(dispatchAgentRequest(api, "set_frame_style", { id: "f", stroke: { ...dashed, dash: [1] } }).ok, true);
  assert.deepEqual((success(api.getElement("r")) as { style: { stroke: Stroke } }).style.stroke, dashed);
  assert.equal(dispatchAgentRequest(api, "set_shape_style", { id: "r", stroke: { ...dashed, dash: [] } }).ok, false);
  assert.equal(dispatchAgentRequest(api, "set_border", { id: "r", border: { top: dashed } }).ok, false);
});

test("線の節は全辺の線にだけ実線と破線の切り換えを出し、破線では線と隙間の長さを並べる", () => {
  const solid = renderToStaticMarkup(<StrokeEditor style={rectangle({ style: { stroke: { color: "#000000", width: 1 }, cornerRadii: corners(0) } }).style} onChange={noop} />);
  assert.match(solid, /aria-label="線の種類"/);
  assert.doesNotMatch(solid, />隙間</);
  const markup = renderToStaticMarkup(<StrokeEditor style={ellipse({ style: { stroke: { ...dashed, dash: [6] } } }).style} onChange={noop} />);
  assert.match(markup, />隙間</);
  assert.equal(markup.match(/value="6"/g)?.length, 2, "1つだけの並びは線と隙間を同じ長さで出す");
});
