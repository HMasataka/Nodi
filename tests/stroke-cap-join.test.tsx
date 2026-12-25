import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { applyOverride } from "../src/document/overrides.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { createAgentApi } from "../src/agent/api.ts";
import { createHistory } from "../src/document/history.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { overrideTargetOf } from "../src/pages/editor/components/molecules/InstanceOverrides/InstanceOverrides.tsx";
import { renderSingleFramePng } from "./support/framePng.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { component, document, frame, instance, path, rectangle, success } from "./support/factories.ts";
import type { Document, DocumentNode } from "../src/document/types.ts";
import { overrideValueIssues, parseDocument, serializeDocument } from "../src/persistence/format.ts";
import { setFrameStyle, setInstanceOverride, setNodeStyle } from "../src/document/commands/index.ts";

const line = [{ kind: "move" as const, x: 0, y: 0 }, { kind: "line" as const, x: 1, y: 0.5 }, { kind: "line" as const, x: 0, y: 1 }];
const noOp = () => {};

function wire(node: Record<string, unknown>) {
  return JSON.stringify({ version: 1, children: [{ id: "f", name: "F", type: "frame", x: 0, y: 0, width: 100, height: 100, style: { fill: null }, children: [node] }] });
}
const wirePath = (stroke: Record<string, unknown>) => ({ id: "p", name: "P", type: "path", x: 0, y: 0, width: 10, height: 10, commands: line, style: { fill: null, stroke } });

test("パスの線の端と角を保存・再読込し、既定の平らな端と尖った角は書かない", () => {
  const parsed = success(parseDocument(wire(wirePath({ color: "#000000", width: 2, cap: "round", join: "bevel" }))));
  const saved = success(serializeDocument(parsed));
  assert.match(saved, /"cap": "round"/);
  assert.match(saved, /"join": "bevel"/);
  assert.deepEqual(success(parseDocument(saved)), parsed);

  const defaults = success(serializeDocument(success(parseDocument(wire(wirePath({ color: "#000000", width: 2, cap: "butt", join: "miter" }))))));
  assert.doesNotMatch(defaults, /"cap"|"join"/);
});

test("パス以外の線や不正な値の端と角は、読み込みでも編集でも拒否する", () => {
  const rect = { id: "r", name: "R", type: "rectangle", x: 0, y: 0, width: 10, height: 10, style: { fill: null, stroke: { color: "#000000", width: 1, cap: "round" } } };
  assert.equal(parseDocument(wire(rect)).type, "Failure");
  assert.equal(parseDocument(wire(wirePath({ color: "#000000", width: 1, join: "sharp" }))).type, "Failure");

  const current = document(rectangle({ id: "rect" }), path({ id: "line", commands: line }), frame({ id: "box" }));
  assert.equal(setNodeStyle(current, "rect", { stroke: { color: "#000000", width: 1, cap: "round" } }).type, "Failure");
  assert.equal(setFrameStyle(current, "box", { stroke: { color: "#000000", width: 1, join: "round" } }).type, "Failure");
  const updated = success(setNodeStyle(current, "line", { stroke: { color: "#000000", width: 1, cap: "square", join: "miter" } }));
  const node = updated.children[1];
  // 既定の角は内部でも省き、保存したときと同じ形にそろえる。
  assert.deepEqual(node.type === "path" ? node.style.stroke : null, { color: "#000000", width: 1, cap: "square" });
});

test("編集画面の SVG と PNG で、パスの線の端と角を同じ形で描く", async () => {
  const node = path({ width: 100, height: 50, commands: line, style: { fill: null, stroke: { color: "#112233", width: 6, cap: "round", join: "bevel" } } });
  const markup = renderToStaticMarkup(<CanvasNode node={node} selectedId={null}
    interaction={{ onNodePointerDown: noOp, onResizePointerDown: noOp, onNodePointerMove: noOp, onNodePointerUp: noOp, onImageError: noOp }} />);
  assert.match(markup, /stroke-linecap="round" stroke-linejoin="bevel" stroke-miterlimit="4"/);

  const strokes: unknown[] = [];
  const ctx = { save() {}, restore() {}, translate() {}, rotate() {}, beginPath() {}, rect() {}, clip() {}, moveTo() {}, lineTo() {}, bezierCurveTo() {}, ellipse() {}, closePath() {}, fill() {},
    lineCap: "", lineJoin: "", miterLimit: 10, strokeStyle: "",
    stroke() { strokes.push([this.strokeStyle, this.lineCap, this.lineJoin, this.miterLimit]); } };
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"])) };
  // 矩形の閉じた内側線は既定の形で描く（前に描いたパスの形を引き継がない）。
  const rendered = await renderSingleFramePng(frame({ style: { fill: null, stroke: null }, children: [node, rectangle({ style: { fill: null, stroke: { color: "#445566", width: 1 } } })] }),
    { createCanvas: () => canvas as unknown as HTMLCanvasElement, loadImage: async () => ({}) as HTMLImageElement });
  success(rendered);
  assert.deepEqual(strokes, [["#112233", "round", "bevel", 4], ["#445566", "butt", "miter", 4]]);
});

test("パスのプロパティの線の節にだけ、見出しを添えて端と角の切り換えを置く", () => {
  const inspect = (selected: DocumentNode) => renderToStaticMarkup(<Inspector selected={selected} onShapeStyle={noOp} onFrameStyle={noOp} onRename={noOp}
    onGeometry={noOp} onRotation={noOp} onOpacity={noOp} onShadow={noOp} onBlur={noOp} onMask={noOp} onTextContent={noOp} onTextStyle={noOp}
    onTextMarkRange={noOp} onFrameLayout={noOp} onSizeConstraint={noOp} onImageStyle={noOp} onPath={noOp} onDuplicate={noOp} onDelete={noOp}
    onReorder={noOp} onExportFrame={noOp} onCopyId={noOp} onOpenAnimation={noOp} onAddAnimation={noOp} isExporting={false} onCreateComponent={noOp} onGoToDefinition={noOp}
    onSetOverride={noOp} onDetach={noOp} />);
  const markup = inspect(path({ commands: line, style: { fill: null, stroke: { color: "#000000", width: 1, cap: "round" } } }));
  assert.match(markup, /<span class="field-label-text" aria-hidden="true">端<\/span><div role="radiogroup" aria-label="線の端"/);
  assert.match(markup, /aria-label="線の端".*?aria-checked="true"[^>]*>丸</);
  assert.match(markup, /aria-label="線の角".*?aria-checked="true"[^>]*>尖り</);
  assert.doesNotMatch(inspect(rectangle({ style: { fill: null, stroke: { color: "#000000", width: 1 } } })), /線の端|線の角/);
});

test("インスタンスでパスの線を上書きすると端と角も変えられ、ほかの種類の線には指定できない", () => {
  const icon = component({ id: "cp", node: frame({ id: "root", width: 40, height: 40, children: [
    path({ id: "arrow", commands: line, style: { fill: null, stroke: { color: "#000000", width: 2 } } }),
    rectangle({ id: "plate" }),
  ] }) });
  let current: Document = { ...document(instance({ id: "use", componentRef: "cp", width: 40, height: 40 })), components: [icon] };
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; } });
  assert.equal(dispatchAgentRequest(api, "set_instance_override", { id: "use", childId: "arrow", override: { style: { stroke: { color: "#000000", width: 2, cap: "round", join: "round" } } } }).ok, true);
  assert.equal(dispatchAgentRequest(api, "set_instance_override", { id: "use", childId: "plate", override: { style: { stroke: { color: "#000000", width: 1, cap: "round" } } } }).ok, false);
  const resolved = resolveDocumentInstances(current).children[0];
  const arrow = resolved.type === "frame" ? resolved.children[0] : null;
  assert.deepEqual(arrow?.type === "path" ? arrow.style.stroke : null, { color: "#000000", width: 2, cap: "round", join: "round" });
  assert.deepEqual(success(parseDocument(success(serializeDocument(current)))), current);
  assert.equal(setInstanceOverride(current, "use", "arrow", { style: { stroke: { color: "#000000", width: 2, cap: "flat" } } }, overrideValueIssues).type, "Failure");

  // 上書きの状態のプロパティでも、パスの線にだけ端と角を出す。
  const overrideMarkup = (key: string) => {
    const target = overrideTargetOf(icon.node, [icon], key)!;
    return renderToStaticMarkup(<Inspector selected={instance({ componentRef: "cp" })} onRename={noOp} onGeometry={noOp} onRotation={noOp} onOpacity={noOp} onShadows={noOp} onBlur={noOp}
      onMask={noOp} onTextContent={noOp} onTextStyle={noOp} onTextMarkRange={noOp} onShapeStyle={noOp} onFrameStyle={noOp} onFrameLayout={noOp} onSizeConstraint={noOp}
      onImageStyle={noOp} onPath={noOp} onDuplicate={noOp} onDelete={noOp} onReorder={noOp} onExportFrame={noOp} onCopyId={noOp} onOpenAnimation={noOp}
      onAddAnimation={noOp} isExporting={false} onCreateComponent={noOp} onGoToDefinition={noOp} onSetOverride={noOp} onDetach={noOp}
      override={{ instanceName: "Icon", node: applyOverride(target.node, undefined), inAutoLayout: false, onBack: noOp, onResetAll: noOp, onReset: noOp }} />);
  };
  assert.match(overrideMarkup("arrow"), /aria-label="線の端"/);
  assert.doesNotMatch(overrideMarkup("plate"), /線の端/);
});

test("MCP の set_shape_style でパスの線の端と角を変え、要素の情報に返す", () => {
  let current = document(path({ id: "line", commands: line }), rectangle({ id: "rect" }));
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; } });
  assert.equal(dispatchAgentRequest(api, "set_shape_style", { id: "line", stroke: { color: "#000000", width: 3, cap: "round", join: "round" } }).ok, true);
  const element = dispatchAgentRequest(api, "get_element", { id: "line" });
  assert.ok(element.ok);
  assert.match(JSON.stringify(element), /"cap":"round","join":"round"/);
  const rejected = dispatchAgentRequest(api, "set_shape_style", { id: "rect", stroke: { color: "#000000", width: 1, cap: "round" } });
  assert.equal(rejected.ok, false);
});

test("パスの線は破線と端・角を一緒に持ち、保存・再読込と描画で両方を保つ", () => {
  const parsed = success(parseDocument(wire(wirePath({ color: "#000000", width: 2, dash: [4, 2], cap: "round", join: "bevel" }))));
  const saved = success(serializeDocument(parsed));
  assert.deepEqual(success(parseDocument(saved)), parsed);
  const frameNode = parsed.children[0];
  if (frameNode.type !== "frame") assert.fail("フレームがありません");
  const markup = renderToStaticMarkup(<CanvasNode node={frameNode.children[0]} selectedId={null}
    interaction={{ onNodePointerDown: noOp, onResizePointerDown: noOp, onNodePointerMove: noOp, onNodePointerUp: noOp, onImageError: noOp }} />);
  assert.match(markup, /stroke-dasharray="4 2"/);
  assert.match(markup, /stroke-linecap="round"/);
  assert.match(markup, /stroke-linejoin="bevel"/);
});
