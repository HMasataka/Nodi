import assert from "node:assert/strict";
import { test } from "vitest";

import type { Document } from "../src/document/types.ts";
import { drawnElementInput } from "../src/pages/editor/creation.ts";
import { resolveForScreen } from "../src/rendering/resolveForScreen.ts";
import { selectableIds } from "../src/pages/editor/selection.ts";
import { absoluteGeometry, drawingGeometry, drawingParentTransform, marqueeTargets } from "../src/pages/editor/geometry.ts";
import { addNode, findNode } from "../src/document/commands/index.ts";
import { component, document, frame, instance, rectangle, success } from "./support/factories.ts";
import { dragGeometry, dropIntoSlot, parentTransformOf } from "../src/pages/editor/dragging.ts";
import { finishPenInput, penLocalPoint } from "../src/pages/editor/pen.ts";

// 縦の自動レイアウトに a・b・入れ子のフレームを並べる。保存した座標はどれも 0 で、画面では上から順に並ぶ。
function column(): Document {
  return document(
    frame({ id: "column", x: 100, y: 100, width: 200, height: 300, layoutMode: "vertical", padding: 10, gap: 10, children: [
      rectangle({ id: "a", width: 100, height: 50 }),
      rectangle({ id: "b", width: 100, height: 50 }),
      frame({ id: "nested", width: 150, height: 100 }),
    ] }),
  );
}

function dragState(design: Document, id: string, mode: "move" | "resize" = "move") {
  const resolved = resolveForScreen(design);
  const { x, y, width, height, rotation } = findNode(resolved, id)!;
  return { mode, id, original: design, resolved, pointerId: 1, clientX: 0, clientY: 0, zoom: 1, x, y, width, height, rotation, parentTransform: parentTransformOf(resolved, id) };
}

test("自動レイアウトの中では、画面で囲んだ要素を選ぶ", () => {
  const design = column();
  // b は画面の (110, 170) から 100×50 に出ている。
  const selection = { start: { x: 105, y: 175 }, end: { x: 215, y: 215 } };
  assert.deepEqual(marqueeTargets(resolveForScreen(design), selection, selectableIds(design)).map(({ id }) => id), ["column", "b"]);
});

test("インスタンスを囲むと、インスタンスと slot に入れた要素を選び、定義の要素は選ばない", () => {
  const design: Document = { ...document(instance({ id: "use", x: 0, y: 0, width: 200, height: 100, slots: { body: [rectangle({ id: "chip", width: 20, height: 20 })] } })),
    components: [component({ node: frame({ id: "root", width: 200, height: 100, children: [
      rectangle({ id: "inner", width: 50, height: 20 }), frame({ id: "body", y: 40, width: 200, height: 60, slot: true }),
    ] }) })] };
  const selection = { start: { x: -5, y: -5 }, end: { x: 205, y: 105 } };
  assert.deepEqual(marqueeTargets(resolveForScreen(design), selection, selectableIds(design)).map(({ id }) => id), ["use", "chip"]);
});

test("自動レイアウトの中のフレームに描くと、押した位置に図形とパスを置く", () => {
  const design = column();
  // nested は画面の (110, 230) に出ている。
  const parent = drawingParentTransform(design, resolveForScreen(design), "nested")!;
  const drawn = success(addNode(design, drawnElementInput("rectangle", drawingGeometry({ x: 120, y: 240 }, { x: 160, y: 270 }, parent), "nested")!));
  assert.deepEqual(absoluteGeometry(resolveForScreen(drawn.document), drawn.node.id), { x: 120, y: 240, width: 40, height: 30 });

  const points = [{ x: 130, y: 250 }, { x: 180, y: 250 }, { x: 180, y: 300 }].map((point) => penLocalPoint(point, parent));
  const path = success(addNode(design, finishPenInput({ parentId: "nested", parentTransform: parent, points, cursor: points[2] }, true)!));
  assert.deepEqual(absoluteGeometry(resolveForScreen(path.document), path.node.id), { x: 130, y: 250, width: 50, height: 50 });
});

test("インスタンスの中のフレームには描けず、フレームの外では文書の座標に描く", () => {
  const design: Document = { ...document(instance({ id: "use" })), components: [component({ node: frame({ id: "root", children: [frame({ id: "inner" })] }) })] };
  const shown = resolveForScreen(design);
  assert.equal(drawingParentTransform(design, shown, "use"), null);
  assert.equal(drawingParentTransform(design, shown, "inner"), null);
  assert.deepEqual(drawingGeometry({ x: 5, y: 6 }, { x: 15, y: 26 }, drawingParentTransform(design, shown, null)!), { x: 5, y: 6, width: 10, height: 20 });
});

test("移動とリサイズは、画面に出ている位置の相手にスナップする", () => {
  const nested = frame({ id: "nested", width: 150, height: 100, children: [rectangle({ id: "dot", x: 20, y: 20, width: 20, height: 20 })] });
  const [root] = column().children;
  const design = document(...(root.type === "frame" ? [{ ...root, children: [...root.children.slice(0, 2), nested] }] : []),
    rectangle({ id: "guide", x: 400, y: 280, width: 40, height: 40 }), rectangle({ id: "low", x: 400, y: 305, width: 7, height: 200 }));
  // dot は画面の (130, 250) にあり、下へ 26 動かすと guide の上端 280 まで 4 なので、30 動いてそろう。
  const moved = dragGeometry(dragState(design, "dot"), { x: 0, y: 26 });
  assert.equal(moved.geometry.y, 50);
  assert.ok(moved.guides.some((guide) => guide.orientation === "horizontal" && guide.position === 280));
  // 右下のつまみは画面の (150, 270) にあり、下へ 33 動かすと low の上端 305 にそろう。
  assert.equal(dragGeometry(dragState(design, "dot", "resize"), { x: 0, y: 33 }).geometry.height, 55);
});

test("slot の中の要素は、インスタンスの向きに合わせて動かす", () => {
  const design: Document = { ...document(instance({ id: "use", x: 0, y: 0, width: 100, height: 100, rotation: 90, slots: { body: [rectangle({ id: "first", x: 5, y: 5, width: 10, height: 10 })] } })),
    components: [component({ node: frame({ id: "root", width: 100, height: 100, children: [frame({ id: "body", width: 100, height: 100, slot: true })] }) })] };
  const { geometry } = dragGeometry({ ...dragState(design, "first"), zoom: 100 }, { x: 0, y: 300 });
  assert.deepEqual([geometry.x, geometry.y].map(Math.round), [305, 5]);
});

test("自動レイアウトの中や回転した要素を slot に落とすと、落とした位置に置く", () => {
  const card = component({ node: frame({ id: "root", width: 300, height: 200, children: [frame({ id: "body", x: 20, y: 50, width: 250, height: 140, slot: true })] }) });
  const design: Document = { ...document(...column().children, rectangle({ id: "tilted", x: 0, y: 500, width: 60, height: 20, rotation: 90 }), instance({ id: "use", x: 500, y: 100, width: 300, height: 200 })), components: [card] };
  const target = { instanceId: "use", key: "body", name: "body", bounds: { x: 520, y: 150, width: 250, height: 140 } };
  // b は画面の (110, 170) から右へ 450 動かす。
  const dropped = success(dropIntoSlot(dragState(design, "b"), target, { x: 450, y: 0 }));
  assert.deepEqual(absoluteGeometry(resolveForScreen(dropped), "b"), { x: 560, y: 170, width: 100, height: 50 });
  // tilted の外接枠は (20, 480) から 20×60。
  const tilted = success(dropIntoSlot(dragState(design, "tilted"), target, { x: 540, y: -300 }));
  assert.deepEqual(absoluteGeometry(resolveForScreen(tilted), "tilted"), { x: 560, y: 180, width: 20, height: 60 });
});
