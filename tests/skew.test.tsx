import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { inspectorHandlers } from "./support/handlers.ts";
import { listLocatedNodes } from "../src/document/geometry.ts";
import { maskPath } from "../src/document/masks.ts";
import { resizeFromWorldDelta } from "../src/pages/editor/geometry.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { shapeNodeStyle } from "../src/pages/editor/canvasStyles.ts";
import { snapMove } from "../src/pages/editor/snapping.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { applyOverride, overrideDiff } from "../src/document/overrides.ts";
import { combineShapes, reparentNode, setSkew } from "../src/document/commands/index.ts";
import { component, corners, document, ellipse, failure, frame, instance, note, rectangle, success } from "./support/factories.ts";
import type { Document, DocumentNode } from "../src/document/types.ts";
import { nodeTransform, type Orientation, orientationFrom, orientationTransform, type Point, transformedCorners, transformPoint } from "../src/document/transform.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const near = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-3, `${message ?? ""} ${actual} !== ${expected}`);
const nearPoints = (actual: readonly Point[], expected: readonly Point[]) => actual.forEach((point, index) => { near(point.x, expected[index].x, `${index}`); near(point.y, expected[index].y, `${index}`); });
const cornersOf = (design: Document, id: string) => {
  const { node, world } = listLocatedNodes(design).find((entry) => entry.node.id === id)!;
  return transformedCorners(world, node.width, node.height);
};

test("中心を軸に、反転・縦・横・回転の順で傾け、面積を変えない", () => {
  const node = rectangle({ x: 10, y: 20, width: 40, height: 20, skewX: 45 });
  nearPoints(cornersOf(document(node), node.id), [{ x: 0, y: 20 }, { x: 40, y: 20 }, { x: 60, y: 40 }, { x: 20, y: 40 }]);
  const vertical = rectangle({ x: 10, y: 20, width: 40, height: 20, skewY: 45, flipX: true });
  near(transformPoint(nodeTransform(vertical), { x: 0, y: 0 }).y, 40);
  for (const [skewX, skewY] of [[45, 45], [60, -30], [-80, 80]]) {
    const { a, b, c, d } = orientationTransform({ rotation: 25, skewX, skewY });
    near(a * d - b * c, 1);
  }
  assert.equal(shapeNodeStyle(rectangle({ rotation: 30, skewX: 10, skewY: -5, flipX: true })).transform, "rotate(30deg) skewX(10deg) skewY(-5deg) scale(-1, 1)");
});

test("変換から向きを求めると、元の回転・傾斜・反転に戻る", () => {
  const orientations: Orientation[] = [{ rotation: 0 }, { rotation: 200, flipX: true }, { rotation: 30, skewX: 20 }, { rotation: 300, skewY: -40, flipY: true }, { rotation: 75, skewX: -50, skewY: 35, flipX: true, flipY: true }];
  for (const orientation of orientations) {
    const found = orientationFrom(orientationTransform(orientation), orientation);
    near(found.rotation % 360, orientation.rotation);
    near(found.skewX, orientation.skewX ?? 0);
    near(found.skewY, orientation.skewY ?? 0);
    assert.equal(found.flipX, Boolean(orientation.flipX));
  }
});

test("傾けた要素のつまみは、反対の角を動かさずに変形前の幅と高さを変える", () => {
  const node = rectangle({ x: 10, y: 20, width: 40, height: 20, rotation: 30, skewX: 25 });
  const { parent } = listLocatedNodes(document(node))[0];
  const resized = resizeFromWorldDelta(node, parent, { x: 7, y: 3 });
  nearPoints([transformPoint(nodeTransform({ ...node, ...resized }), { x: 0, y: 0 }), transformPoint(nodeTransform({ ...node, ...resized }), { x: resized.width, y: resized.height })],
    [transformPoint(nodeTransform(node), { x: 0, y: 0 }), ((corner) => ({ x: corner.x + 7, y: corner.y + 3 }))(transformPoint(nodeTransform(node), { x: 40, y: 20 }))]);
});

test("移動では、傾けたあとの外接する枠がほかの要素に吸い付く", () => {
  const design = document(rectangle({ id: "line", x: 100, y: 200, width: 10, height: 10 }), rectangle({ id: "slanted", x: 0, y: 0, width: 40, height: 20, skewX: 45 }));
  // 外接する枠の左端は -10。110 動かすと 100 に合う。
  assert.equal(snapMove(design, ["slanted"], 109, 0, 1).dx, 110);
});

test("傾けたフレームから外へ移しても、見た目を保つ", () => {
  const panel = frame({ id: "panel", x: 100, y: 50, width: 200, height: 100, skewX: 20, children: [rectangle({ id: "child", x: 20, y: 10, width: 40, height: 20, rotation: 10 })] });
  const before = document(panel);
  const moved = success(reparentNode(before, "child", { parentId: null }));
  nearPoints(cornersOf(moved, "child"), cornersOf(before, "child"));
});

test("インスタンスは、定義のルートの傾斜に自身の回転と傾斜を重ねる", () => {
  const definition = component({ node: frame({ id: "component-root", width: 80, height: 40, skewX: 15 }) });
  const design = (node: DocumentNode): Document => ({ ...document(node), components: [definition] });
  near(resolveDocumentInstances(design(instance({ width: 80, height: 40 }))).children[0].skewX ?? 0, 15);
  const placed = resolveDocumentInstances(design(instance({ width: 80, height: 40, rotation: 40, flipX: true }))).children[0];
  const [outer, inner, actual] = [orientationTransform({ rotation: 40, flipX: true }), orientationTransform({ rotation: 0, skewX: 15 }), orientationTransform(placed)];
  near(actual.a, outer.a * inner.a + outer.c * inner.b);
  near(actual.c, outer.a * inner.c + outer.c * inner.d);
  near(actual.d, outer.b * inner.c + outer.d * inner.d);
});

test("裏返したマスクと傾けたマスクの丸い角は、円弧を曲線に直して正しい角に置く", () => {
  const style = { stroke: null, cornerRadii: { ...corners(0), topLeft: 20 } };
  const flipped = maskPath(rectangle({ x: 0, y: 0, width: 40, height: 40, isMask: true, flipX: true, style }));
  assert.equal(flipped.some((command) => command.kind === "arc"), false);
  const curve = flipped.find((command) => command.kind === "cubic");
  assert.ok(curve?.kind === "cubic");
  nearPoints([{ x: curve.x, y: curve.y }, { x: curve.x1, y: curve.y1 }], [{ x: 20, y: 0 }, { x: 40, y: 20 - 20 * 0.55228 }]);
  const round = maskPath(ellipse({ x: 0, y: 0, width: 40, height: 40, isMask: true, skewX: 45 }));
  const bottom = round.filter((command) => command.kind === "cubic")[0];
  nearPoints([bottom as Point], [{ x: 40, y: 40 }]);
});

test("傾けた図形も、見た目の形のまま合成できる", () => {
  const combined = success(combineShapes(document(rectangle({ id: "a", x: 0, y: 0, width: 40, height: 40, skewX: 45, style: { stroke: null, cornerRadii: corners(0) } }), rectangle({ id: "b", x: 10, y: 10, width: 5, height: 5 })), ["a", "b"], "union"));
  assert.deepEqual([combined.node.x, combined.node.width], [-20, 80]);
});

test("MCP・Undo・保存と再読込・上書きで保たれ、0で外れ、範囲の外とメモは拒否する", () => {
  const editor = agentEditor(document(rectangle({ id: "box" }), note({ id: "memo" })));
  const request = (id: string, patch: object) => dispatchAgentRequest(editor.api, "set_skew", { id, ...patch });
  assert.equal(responseData(request("box", { skewX: 20 })).skewX, 20);
  assert.partialDeepStrictEqual(responseData(request("box", { skewY: -89.5 })), { skewX: 20, skewY: -89.5 });
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal(undo(editor.history).present.children[0].skewY, undefined);
  request("box", { skewX: 0, skewY: 0 });
  assert.deepEqual(editor.document.children[0], rectangle({ id: "box" }));
  for (const patch of [{ skewX: 90 }, { skewY: -90 }, {}]) assert.equal(request("box", patch).ok, false);
  assert.match(failure(setSkew(editor.document, "memo", { skewX: 5 })).message, /メモ/);
  assert.equal(setSkew(editor.document, "box", { skewX: Number.NaN }).type, "Failure");
  assert.equal(serializeDocument(document(note({ skewX: 5 }))).type, "Failure");
  assert.equal(serializeDocument(document(rectangle({ skewX: 0 }))).type, "Failure");

  const [skewed, plain] = [rectangle({ skewX: 10 }), rectangle()];
  assert.deepEqual(success(overrideDiff(skewed, plain)), { skewX: 0 });
  assert.deepEqual(applyOverride(skewed, { skewX: 0 }), plain);
});

test("プロパティに、横と縦の傾斜の欄を出す", () => {
  const markup = renderToStaticMarkup(<Inspector {...inspectorHandlers} selected={rectangle({ skewX: 12 })} />);
  assert.match(markup, /横の傾斜[^]*?value="12"[^]*?縦の傾斜[^]*?value="0"/);
});
