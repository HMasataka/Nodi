import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNodes } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import type { DocumentNode } from "../src/document/types.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { component, document, frame, instance, rectangle, success } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

/** 塗りと重ね合わせを、描いたキャンバスの番号とともに記録する。 */
async function paintedCalls(root: Parameters<typeof renderSingleFramePng>[0]) {
  const calls: string[] = [];
  let nextId = 0;
  function createCanvas() {
    const id = ++nextId;
    const stack: [number, string][] = [];
    const canvas = { id, width: 0, height: 0 };
    const context: Record<string, any> = { canvas, globalAlpha: 1, globalCompositeOperation: "source-over", fillStyle: "",
      save() { stack.push([this.globalAlpha, this.globalCompositeOperation]); }, restore() { [this.globalAlpha, this.globalCompositeOperation] = stack.pop()!; },
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      fill() { calls.push(`${id}: ${this.fillStyle}`); },
      drawImage(source: { id: number }) { calls.push(`${id}: ← ${source.id} ${this.globalCompositeOperation} ${this.globalAlpha}`); } };
    const proxy = new Proxy(context, { get: (target, name) => name in target ? target[name as string] : () => {} });
    return Object.assign(canvas, { getContext: () => proxy, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"])) }) as unknown as HTMLCanvasElement;
  }
  success(await renderSingleFramePng(root, { createCanvas, loadImage: async () => ({}) as HTMLImageElement }));
  return calls;
}
const box = (id: string, fill: string, values: Partial<DocumentNode> = {}) => ({ ...rectangle({ id, name: id, style: { fill } }), ...values }) as DocumentNode;
const markup = (...nodes: DocumentNode[]) => renderToStaticMarkup(<CanvasNodes nodes={nodes} selectedId={null} interaction={canvasInteraction} />);

test("PNG は、混ぜる子を持つフレームを1枚に描いてから外側に重ね、要素は不透明度を掛けた結果を混ぜる", async () => {
  const card = frame({ id: "card", style: { fill: "#0000ff" }, children: [box("marker", "#ffff00", { blendMode: "multiply", opacity: 0.5 })] });
  assert.deepEqual(await paintedCalls(frame({ style: { fill: "#ffffff" }, children: [card] })), [
    "1: #ffffff", "2: #0000ff", "3: #ffff00", "2: ← 3 multiply 0.5", "1: ← 2 source-over 1",
  ]);
  assert.deepEqual(await paintedCalls(frame({ style: { fill: "#ffffff" }, children: [box("plain", "#ffff00")] })), ["1: #ffffff", "1: #ffff00"], "使わなければ、描き方は変わらない");
});

test("編集画面は、混ぜる子を持つフレームの中で混ざりを止める。マスクの中では、切り抜く枠のほうを混ぜる", () => {
  const marker = box("marker", "#ffff00", { blendMode: "multiply" });
  const styleOf = (html: string, label: string) => html.match(new RegExp(`aria-label="${label}"[^>]*style="([^"]*)"`))![1];
  const plain = markup(frame({ name: "外", children: [frame({ name: "中", children: [marker] })] }));
  assert.match(styleOf(plain, "marker"), /mix-blend-mode:multiply/);
  assert.match(styleOf(plain, "中"), /isolation:isolate/);
  assert.doesNotMatch(styleOf(plain, "外"), /isolation/);
  const mask = rectangle({ id: "mask", isMask: true });
  const masked = markup(frame({ children: [mask, box("under", "#00ff00"), marker] }));
  assert.equal([...masked.matchAll(/class="canvas-mask-group"/g)].length, 2);
  assert.match(masked, /class="canvas-mask-group" style="clip-path:[^"]*;mix-blend-mode:multiply"/);
  assert.equal([...markup(frame({ children: [mask, box("under", "#00ff00"), box("over", "#ffff00")] })).matchAll(/class="canvas-mask-group"/g)].length, 1);
  assert.doesNotMatch(markup(frame({ children: [{ ...marker, visible: false }] })), /isolation/);
});

test("インスタンスは自身の指定を使い、なければ定義のルートの指定を使う。上書きの normal で定義の指定を外せる", () => {
  const definition = component({ id: "definition", node: frame({ id: "root", blendMode: "multiply", children: [box("ink", "#ff0000", { blendMode: "darken" })] }) });
  const resolve = (values: Parameters<typeof instance>[0]) => resolveDocumentInstances({ ...document(instance({ componentRef: "definition", ...values })), components: [definition] }).children[0];
  assert.equal(resolve({}).blendMode, "multiply");
  assert.equal(resolve({ blendMode: "screen" }).blendMode, "screen");
  const overridden = resolve({ overrides: { ink: { blendMode: "normal" } } });
  assert.equal(overridden.type === "frame" && overridden.children[0].blendMode, undefined);
});

test("MCP の set_blend_mode で付け外しでき、Undo と保存・再読込で保たれる", () => {
  const editor = agentEditor(document(box("ink", "#ff0000")));
  const request = (args: object) => dispatchAgentRequest(editor.api, "set_blend_mode", args);
  assert.equal(responseData(request({ id: "ink", mode: "overlay" })).blendMode, "overlay");
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal(undo(editor.history).present.children[0].blendMode, undefined);
  assert.equal(responseData(request({ id: "ink", mode: "normal" })).blendMode, undefined);
  assert.equal(request({ id: "ink", mode: "burn" }).ok, false);
});
