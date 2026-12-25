import assert from "node:assert/strict";
import { test } from "vitest";

import { applyAnimations } from "../src/document/animation.ts";
import { findNode } from "../src/document/commands/index.ts";
import { listLocatedNodes } from "../src/document/geometry.ts";
import { resolveForScreen } from "../src/rendering/resolveForScreen.ts";
import type { Animation, Document } from "../src/document/types.ts";
import { document, frame, path, rectangle, success } from "./support/factories.ts";
import { dragNode, dragPathPoint, grabNode } from "../src/pages/editor/dragging.ts";
import { drawingGeometry, drawingParentTransform, marqueeTargets } from "../src/pages/editor/geometry.ts";

// 1 秒かけて右へ 200 動く。300 ms の時点では 60 の位置に見える。
const slide: Animation = { id: "slide", name: "移動", trigger: "load", duration: 1000, delay: 0, repeat: 1,
  tracks: [{ property: "x", keyframes: [{ time: 0, value: 0, easing: "linear" }, { time: 1000, value: 200, easing: "linear" }] }] };

function shownAt(design: Document, timeMs: number): Document {
  return applyAnimations(resolveForScreen(design), timeMs);
}

function drag(design: Document, id: string, mode: "move" | "resize", delta: { x: number; y: number }, corner?: { x: 0 | 1; y: 0 | 1 }) {
  const grabbed = grabNode({ resolved: resolveForScreen(design) }, id)!;
  // スナップで値が変わらないよう、倍率を上げて判定の範囲を狭くする。
  return findNode(success(dragNode({ ...grabbed, mode, corner, original: design, pointerId: 1, clientX: 0, clientY: 0, zoom: 100 }, delta).document), id)!;
}

test("アニメーションの途中でも、移動とリサイズは動かした分だけ元の値が変わる", () => {
  const design = document(rectangle({ id: "box", width: 100, height: 50, animations: [slide] }));
  assert.equal(findNode(shownAt(design, 300), "box")!.x, 60);
  assert.equal(drag(design, "box", "move", { x: 10, y: 0 }).x, 10);
  const resized = drag(design, "box", "resize", { x: 10, y: 5 });
  assert.deepEqual([resized.x, resized.width, resized.height], [0, 110, 55]);
});

test("アニメーションの途中でも、パスの点を掴んだだけでは動かず、動かした分だけ元の点が変わる", () => {
  const design = document(path({ id: "line", width: 100, height: 100, animations: [slide],
    commands: [{ kind: "move", x: 0, y: 0 }, { kind: "line", x: 0.5, y: 0.5 }, { kind: "line", x: 1, y: 0 }] }));
  const shown = shownAt(design, 300);
  const { node, world } = listLocatedNodes(shown)[0];
  assert.ok(node.type === "path");
  // 2 つ目の点は、画面では (60 + 50, 50) に見えている。
  assert.deepEqual(dragPathPoint(node, world, 1, "anchor", { x: 110, y: 50 }), node.commands);
  assert.deepEqual(dragPathPoint(node, world, 1, "anchor", { x: 120, y: 50 })?.[1], { kind: "line", x: 0.6, y: 0.5 });
});

test("アニメーションの途中の位置で囲んだ要素を選び、動いているフレームの中でも押した位置に描く", () => {
  const design = document(frame({ id: "moving", y: 0, width: 100, height: 100, animations: [slide] }));
  const shown = shownAt(design, 300);
  assert.deepEqual(marqueeTargets(shown, { start: { x: 130, y: 10 }, end: { x: 150, y: 30 } }).map(({ id }) => id), ["moving"]);
  assert.deepEqual(marqueeTargets(shown, { start: { x: 10, y: 10 }, end: { x: 30, y: 30 } }), []);
  assert.deepEqual(drawingGeometry({ x: 70, y: 10 }, { x: 90, y: 30 }, drawingParentTransform(design, shown, "moving")!), { x: 10, y: 10, width: 20, height: 20 });
});

test("移動とリサイズは、保存している位置と大きさに動かした分だけを足す", () => {
  const column = document(frame({ id: "column", x: 0, y: 0, width: 300, height: 300, layoutMode: "vertical", padding: 24, children: [rectangle({ id: "item", x: 3, y: 4, width: 100, height: 50 })] }));
  // 画面では (24, 24) に並ぶが、保存している位置は (3, 4)。
  const moved = drag(column, "item", "move", { x: 40, y: 30 });
  assert.deepEqual([moved.x, moved.y, moved.width, moved.height], [43, 34, 100, 50]);
  const still = drag(column, "item", "resize", { x: 20, y: 20 });
  assert.deepEqual([still.x, still.y, still.width, still.height], [3, 4, 120, 70]);
  // 左上のつまみを引くと、右下を動かさないように位置も動く。
  const resized = drag(column, "item", "resize", { x: -20, y: -10 }, { x: 0, y: 0 });
  assert.deepEqual([resized.x, resized.y, resized.width, resized.height], [-17, -6, 120, 60]);
});

test("反転した要素のつまみは、ポインタと同じ向きに大きさを変える", () => {
  const design = document(rectangle({ id: "mirrored", x: 100, y: 0, width: 100, height: 50, flipX: true }));
  // 左右を裏返しているので、要素の右下のつまみは画面では左下にある。
  const resized = drag(design, "mirrored", "resize", { x: -30, y: 0 });
  assert.deepEqual([resized.x, resized.width], [70, 130]);
});
