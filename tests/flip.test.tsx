import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { createAgentApi } from "../src/agent/api.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { listLocatedNodes } from "../src/document/geometry.ts";
import { matchShortcut } from "../src/pages/editor/shortcuts.ts";
import { renderFramePng } from "../src/export/framePng.ts";
import { resizeFromWorldDelta } from "../src/pages/editor/geometry.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { commit, createHistory, undo } from "../src/document/history.ts";
import { component, document, failure, frame, instance, note, rectangle, resolveHex, success, text } from "./support/factories.ts";
import type { Document, DocumentNode } from "../src/document/types.ts";
import { Inspector, moreMenuEntries } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { nodeTransform, transformedCorners, transformPoint } from "../src/document/transform.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";
import { reparentNode, setFlip, toggleFlip } from "../src/document/commands/index.ts";
import { shapeNodeStyle, textNodeStyle } from "../src/pages/editor/canvasStyles.ts";

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);
}

function worldCorners(doc: Document, id: string) {
  const located = listLocatedNodes(doc).find(({ node }) => node.id === id);
  if (!located) assert.fail(`${id} がありません`);
  return transformedCorners(located.world, located.node.width, located.node.height);
}

test("反転は裏返した向きだけを true で保存し、false の明示とメモの反転を拒否する", () => {
  const original = document(frame({ flipX: true, children: [rectangle({ flipY: true, rotation: 30 }), text()] }));
  const json = success(serializeDocument(original));
  const wire = JSON.parse(json).children[0];
  assert.equal(wire.flipX, true);
  assert.equal(Object.hasOwn(wire, "flipY"), false);
  assert.deepEqual([wire.children[0].flipY, wire.children[0].rotation, Object.hasOwn(wire.children[0], "flipX")], [true, 30, false]);
  assert.equal(Object.hasOwn(wire.children[1], "flipX"), false);
  assert.deepEqual(success(parseDocument(json)), original);

  const explicitFalse = JSON.stringify({ version: 1, children: [{ ...JSON.parse(json).children[0], flipY: false }] });
  assert.equal(parseDocument(explicitFalse).type, "Failure");
  assert.equal(serializeDocument(document(note({ flipX: true }))).type, "Failure");
});

test("反転は中心を軸に回転より先に掛かり、位置と大きさを変えない", () => {
  const node = rectangle({ x: 10, y: 20, width: 40, height: 20, flipX: true });
  const flipped = nodeTransform(node);
  // 左上の角は右上へ移り、中心は動かない。
  assert.deepEqual(transformPoint(flipped, { x: 0, y: 0 }), { x: 50, y: 20 });
  assert.deepEqual(transformPoint(flipped, { x: 20, y: 10 }), { x: 30, y: 30 });
  // 裏返してから 90° 回すので、右端の中点は中心の真上に来る（回してから裏返すと真下になる）。
  const turned = nodeTransform({ ...node, rotation: 90 });
  const right = transformPoint(turned, { x: 40, y: 10 });
  const center = transformPoint(turned, { x: 20, y: 10 });
  near(right.x - center.x, 0);
  near(right.y - center.y, -20);
});

test("反転した要素のつまみを動かしても、反対の角は画面上の位置を保つ", () => {
  const node = rectangle({ x: 10, y: 20, width: 40, height: 20, rotation: 30, flipX: true });
  const parent = listLocatedNodes(document(node))[0].parent;
  const anchor = transformPoint(nodeTransform(node), { x: 0, y: 0 });
  const resized = resizeFromWorldDelta(node, parent, { x: 7, y: -3 }, { x: 1, y: 1 });
  const after = transformPoint(nodeTransform({ ...node, ...resized }), { x: 0, y: 0 });
  near(after.x, anchor.x);
  near(after.y, anchor.y);
});

test("反転の指定は変わらないとき同じ文書を返し、切り換えは要素ごとに今の向きを反対にする", () => {
  const original = document(rectangle({ id: "a" }), rectangle({ id: "b", flipX: true }), note());
  assert.equal(success(setFlip(original, "b", { flipX: true })), original);
  const unflipped = success(setFlip(original, "b", { flipX: false }));
  assert.equal(Object.hasOwn(unflipped.children[1], "flipX"), false);
  const toggled = success(toggleFlip(original, ["a", "b"], "x"));
  assert.deepEqual(toggled.children.slice(0, 2).map((node) => node.flipX), [true, undefined]);
  assert.equal(toggled.children[0].flipY, undefined);
  assert.match(failure(setFlip(original, "note", { flipX: true })).message, /メモ/);
  assert.equal(toggleFlip(original, ["a", "note"], "y").type, "Failure");
  assert.equal(setFlip(original, "a", {}).type, "Failure");
});

test("反転した親から外へ移しても見た目を保ち、裏返りは左右の反転として残す", () => {
  const child = rectangle({ id: "child", x: 20, y: 10, width: 40, height: 20, rotation: 30 });
  const panel = frame({ id: "panel", x: 100, y: 50, width: 200, height: 100, flipX: true, children: [child] });
  const before = document(panel);
  const expected = worldCorners(before, "child");
  const moved = success(reparentNode(before, "child", { parentId: null }));
  const placed = moved.children.find((node) => node.id === "child")!;
  assert.equal(placed.flipX, true);
  assert.equal(placed.flipY, undefined);
  worldCorners(moved, "child").forEach((point, index) => {
    near(point.x, expected[index].x);
    near(point.y, expected[index].y);
  });
});

test("インスタンスは定義のルートの反転に自身の反転を重ねる", () => {
  const definition = component({ node: frame({ id: "component-root", flipX: true }) });
  const design = (node: DocumentNode): Document => ({ ...document(node), components: [definition] });
  const plain = resolveDocumentInstances(design(instance())).children[0];
  assert.equal(plain.flipX, true);
  const both = resolveDocumentInstances(design(instance({ flipX: true, flipY: true }))).children[0];
  assert.deepEqual([both.flipX, both.flipY], [undefined, true]);
});

test("編集画面は回転の後ろに反転の scale を並べ、反転した要素の寸法の札を読める向きに戻す", () => {
  assert.equal(shapeNodeStyle(rectangle({ rotation: 30, flipX: true }), resolveHex).transform, "rotate(30deg) scale(-1, 1)");
  assert.equal(textNodeStyle(text({ flipY: true }), resolveHex).transform, "scale(1, -1)");
  assert.equal(shapeNodeStyle(rectangle(), resolveHex).transform, undefined);
  const interaction = { onNodePointerDown: () => {}, onResizePointerDown: () => {}, onNodePointerMove: () => {}, onNodePointerUp: () => {}, onImageError: () => {} };
  const markup = renderToStaticMarkup(<CanvasNode node={frame({ id: "outer", flipX: true, children: [rectangle({ id: "inner", flipX: true }), rectangle({ id: "plain" })] })}
    selectedId="plain" interaction={interaction} />);
  const label = /<span class="canvas-size-label"[^>]*>/.exec(markup)?.[0] ?? "";
  assert.match(label, /--canvas-label-flip-x:\s*-1/);
  const nested = renderToStaticMarkup(<CanvasNode node={frame({ id: "outer", flipX: true, children: [rectangle({ id: "inner", flipX: true })] })}
    selectedId="inner" interaction={interaction} />);
  assert.doesNotMatch(/<span class="canvas-size-label"[^>]*>/.exec(nested)?.[0] ?? "", /--canvas-label-flip/, "二重に裏返した要素の札は戻さない");
});

test("PNG は中心へ移してから回転し、反転の scale を掛ける", async () => {
  const calls: unknown[][] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (key === "measureText") return (value: string) => ({ width: value.length * 8 });
      if (key === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (key === "getImageData") return (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height });
      if (key === "createLinearGradient" || key === "createRadialGradient") return () => ({ addColorStop: () => {} });
      return (...args: unknown[]) => { calls.push([key, ...args]); };
    },
    set(target, key: string, value) { target[key] = value; return true; },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"], { type: "image/png" })) };
  ctx.canvas = canvas;
  const child = rectangle({ x: 10, y: 20, width: 40, height: 20, rotation: 90, flipX: true });
  success(await renderFramePng(frame({ children: [child] }), { createCanvas: () => canvas as unknown as HTMLCanvasElement, loadImage: async () => ({}) as HTMLImageElement }));
  const transforms = calls.filter(([method]) => ["translate", "rotate", "scale"].includes(method as string));
  assert.deepEqual(transforms.slice(1), [["translate", 10, 20], ["translate", 20, 10], ["rotate", Math.PI / 2], ["scale", -1, 1], ["translate", -20, -10]]);
});

test("⇧H・⇧V で反転し、「⋯」メニューとプロパティの切り換えから同じ操作を呼ぶ", () => {
  assert.deepEqual(matchShortcut({ key: "H", code: "KeyH", shiftKey: true, metaKey: false, ctrlKey: false, altKey: false }, true), { id: "flip", axis: "x" });
  assert.deepEqual(matchShortcut({ key: "V", code: "KeyV", shiftKey: true, metaKey: false, ctrlKey: false, altKey: false }, true), { id: "flip", axis: "y" });
  assert.deepEqual(matchShortcut({ key: "v", code: "KeyV", shiftKey: false, metaKey: false, ctrlKey: false, altKey: false }, true), { id: "tool", tool: "select" });

  const flipped: string[] = [];
  const actions = { rename: () => {}, duplicate: () => {}, remove: () => {}, reorder: () => {}, createComponent: () => {}, exportFrame: () => {}, copyId: () => {},
    flip: (axis: string) => flipped.push(axis) };
  const items = moreMenuEntries(rectangle(), 1, false, actions).flatMap((entry) => entry.type === "item" ? [entry] : []);
  const horizontal = items.find((item) => item.label === "左右に反転")!;
  const vertical = items.find((item) => item.label === "上下に反転")!;
  assert.deepEqual([horizontal.shortcut, vertical.shortcut], ["⇧H", "⇧V"].map((label) => /mac/i.test(globalThis.navigator?.platform ?? "") ? label : label.replace("⇧", "Shift+")));
  horizontal.onSelect();
  vertical.onSelect();
  assert.deepEqual(flipped, ["x", "y"]);
  const noteItems = moreMenuEntries(note(), 1, false, actions).flatMap((entry) => entry.type === "item" ? [entry] : []);
  assert.equal(noteItems.find((item) => item.label === "左右に反転")?.disabled, true);

  const noOp = () => {};
  const handlers = { onRename: noOp, onGeometry: noOp, onRotation: noOp, onOpacity: noOp, onShadows: noOp, onBlur: noOp, onMask: noOp,
    onTextContent: noOp, onTextStyle: noOp, onTextMarkRange: noOp, onShapeStyle: noOp, onFrameStyle: noOp, onFrameLayout: noOp,
    onSizeConstraint: noOp, onImageStyle: noOp, onPath: noOp, onDuplicate: noOp, onDelete: noOp, onReorder: noOp, onExportFrame: noOp,
    onCopyId: noOp, onOpenAnimation: noOp, onAddAnimation: noOp, isExporting: false, onCreateComponent: noOp, onGoToDefinition: noOp, onSetOverride: noOp, onResetOverride: noOp, onDetach: noOp };
  const markup = renderToStaticMarkup(<Inspector {...handlers} selected={rectangle({ flipX: true })} onFlip={noOp} />);
  const toggles = [...markup.matchAll(/<button type="button" class="flip-toggle" aria-pressed="(true|false)">.*?<\/svg>([^<]+)<\/button>/g)].map(([, pressed, label]) => [label, pressed]);
  assert.deepEqual(toggles, [["左右に反転", "true"], ["上下に反転", "false"]]);
});

test("MCP の set_flip は反転を変えて要素の情報に出し、Undo で戻る", () => {
  let history = createHistory(document(rectangle()), true);
  const api = createAgentApi({ getDocument: () => history.present, getHistory: () => history, getSelectedId: () => null, apply: (next) => { history = commit(history, next); } });
  assert.equal(Object.hasOwn(success(api.getElement("rectangle")), "flipX"), false);
  assert.equal(dispatchAgentRequest(api, "set_flip", { id: "rectangle", flipX: true }).ok, true);
  const element = success(api.getElement("rectangle"));
  assert.deepEqual([element.flipX, Object.hasOwn(element, "flipY")], [true, false]);
  assert.equal(dispatchAgentRequest(api, "set_flip", { id: "rectangle", flipX: "yes" }).ok, false);
  assert.equal(dispatchAgentRequest(api, "set_flip", { id: "rectangle" }).ok, false);
  history = undo(history);
  assert.equal(Object.hasOwn(success(api.getElement("rectangle")), "flipX"), false);
});
