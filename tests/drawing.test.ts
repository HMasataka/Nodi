import assert from "node:assert/strict";
import { test } from "vitest";

import { cameraWorldPoint } from "../src/pages/editor/camera.ts";
import { success } from "./support/factories.ts";
import { addNode, createDocument } from "../src/document/commands/index.ts";
import { commit, createHistory, undo } from "../src/document/history.ts";
import { drawingGeometry, drawingParentTransform } from "../src/pages/editor/geometry.ts";

test("ズーム・スクロールされた画面座標からドラッグの位置と寸法を得る", () => {
  const camera = { zoom: 2, scrollLeft: 100, scrollTop: -20 };
  const start = cameraWorldPoint(camera, { x: 300, y: 220 });
  const end = cameraWorldPoint(camera, { x: 180, y: 120 });
  assert.deepEqual(drawingGeometry(start, end), { x: 140, y: 50, width: 60, height: 50 });
});

test("入れ子フレーム内の作成は親基準の座標になり、確定まで履歴に入らない", () => {
  const outer = success(addNode(createDocument(), { type: "frame", x: 100, y: 80, width: 400, height: 300 }));
  const inner = success(addNode(outer.document, { type: "frame", parentId: outer.node.id, x: 20, y: 30, width: 200, height: 150 }));
  const parent = drawingParentTransform(inner.document, inner.document, inner.node.id)!;
  const geometry = drawingGeometry({ x: 140, y: 140 }, { x: 180, y: 190 }, parent);
  assert.deepEqual(geometry, { x: 20, y: 30, width: 40, height: 50 });
  const history = createHistory(inner.document, true);
  assert.equal(history.past.length, 0);
  const drawn = success(addNode(inner.document, { type: "ellipse", parentId: inner.node.id, ...geometry }));
  assert.equal(undo(commit(history, drawn.document)).present, inner.document);
  assert.equal(drawingParentTransform(drawn.document, drawn.document, drawn.node.id), null);
  assert.equal(drawingParentTransform(inner.document, inner.document, "missing"), null);
});
