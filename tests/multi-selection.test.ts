import assert from "node:assert/strict";
import { test } from "vitest";

import { absoluteGeometry } from "../src/pages/editor/geometry.ts";
import { nodesInMarquee } from "./support/marquee.ts";
import { toggleSelection } from "../src/pages/editor/selection.ts";
import { addNode, createDocument, deleteNodes, findNode, moveNodes } from "../src/document/commands/index.ts";
import { commit, createHistory, isDirty, redo, undo } from "../src/document/history.ts";
import { component, defined, document, frame, instance, rectangle, success } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

test("Shift 選択と範囲選択は履歴を変えず、別フレームの要素を見つける", () => {
  const firstFrame = success(addNode(createDocument(), { type: "frame", x: 100, y: 50, width: 150, height: 130 }));
  const first = success(addNode(firstFrame.document, { type: "rectangle", parentId: firstFrame.node.id, x: 10, y: 20, width: 40, height: 30 }));
  const secondFrame = success(addNode(first.document, { type: "frame", x: 300, y: 150, width: 140, height: 120 }));
  const second = success(addNode(secondFrame.document, { type: "rectangle", parentId: secondFrame.node.id, x: 15, y: 25, width: 40, height: 30 }));
  const history = createHistory(second.document, true);
  assert.deepEqual(toggleSelection(toggleSelection([], first.node.id), second.node.id), [first.node.id, second.node.id]);
  assert.deepEqual(toggleSelection([first.node.id, second.node.id], first.node.id), [second.node.id]);
  assert.deepEqual(nodesInMarquee(second.document, { x: 105, y: 65, width: 255, height: 150 }), [firstFrame.node.id, first.node.id, secondFrame.node.id, second.node.id]);
  assert.deepEqual(nodesInMarquee(second.document, { x: 250, y: 60, width: 50, height: 300 }), []);
  assert.equal(isDirty(history), false);
  assert.equal(history.past.length, 0);

  const moved = success(moveNodes(second.document, [first.node.id, second.node.id], 20, -10));
  assert.deepEqual(absoluteGeometry(moved, first.node.id), { x: 130, y: 60, width: 40, height: 30 });
  assert.deepEqual(absoluteGeometry(moved, second.node.id), { x: 335, y: 165, width: 40, height: 30 });
  assert.equal(defined(findNode(moved, firstFrame.node.id)).x, 100);
  assert.equal(defined(findNode(moved, secondFrame.node.id)).x, 300);
  const changed = commit(history, moved);
  assert.equal(changed.past.length, 1);
  assert.equal(undo(changed).present, second.document);
  assert.equal(redo(undo(changed)).present, moved);
  assert.deepEqual(success(parseDocument(success(serializeDocument(moved)))), moved);

  const parentMoved = success(moveNodes(second.document, [firstFrame.node.id, first.node.id], 20, 10));
  assert.equal(defined(findNode(parentMoved, first.node.id)).x, 10);
  assert.equal(defined(absoluteGeometry(parentMoved, first.node.id)).x, 130);
  assert.equal(moveNodes(second.document, [first.node.id, "missing"], 1, 1).type, "Failure");
  assert.equal(moveNodes(second.document, [first.node.id], Infinity, 0).type, "Failure");
  assert.equal(second.document.children[0].x, 100);

  const deleted = success(deleteNodes(second.document, [first.node.id, second.node.id]));
  assert.equal(findNode(deleted, first.node.id), undefined);
  assert.equal(findNode(deleted, second.node.id), undefined);
  assert.equal(commit(history, deleted).past.length, 1);
  assert.equal(deleteNodes(second.document, [first.node.id, "missing"]).type, "Failure");
  assert.equal(findNode(success(deleteNodes(second.document, [firstFrame.node.id, first.node.id])), first.node.id), undefined);
});

test("slot の中の要素も、文書の座標で同じ量だけ動く", () => {
  const card = component({ id: "cp_card", node: frame({ id: "card-root", width: 200, height: 200, children: [
    frame({ id: "body", x: 20, y: 30, width: 100, height: 100, slot: true }), frame({ id: "turned", width: 100, height: 100, rotation: 90, slot: true }),
  ] }) });
  const content = frame({ id: "content", x: 5, y: 6, children: [rectangle({ id: "inner", x: 1, y: 2 })] });
  const original = { ...document(
    instance({ id: "card", componentRef: "cp_card", width: 200, height: 200, slots: { body: [content], turned: [rectangle({ id: "in-turned", x: 5, y: 6 })] } }),
    rectangle({ id: "outside", x: 10, y: 10 }),
  ), components: [card] };
  const position = (doc: typeof original, id: string) => { const node = findNode(doc, id)!; return [Math.round(node.x), Math.round(node.y)]; };
  const move = (...ids: string[]) => success(moveNodes(original, ids, 10, 0)) as typeof original;

  const moved = move("content", "in-turned", "outside");
  assert.deepEqual(position(moved, "content"), [15, 6]);
  // 90° 回転した slot の中では、右への移動は中の座標の上への移動になる。
  assert.deepEqual(position(moved, "in-turned"), [5, -4]);
  assert.deepEqual(position(moved, "outside"), [20, 10]);
  assert.deepEqual(position(moved, "inner"), [1, 2]);
  success(serializeDocument(moved));
  // 親やインスタンスと同時に選んでも、中身は二重に動かない。
  assert.deepEqual(position(move("content", "inner"), "inner"), [1, 2]);
  assert.deepEqual(position(move("card", "content"), "content"), [5, 6]);
  assert.deepEqual(position(move("card", "content"), "card"), [10, 0]);
});

test("座標が変わらない移動では文書も履歴も変えない", () => {
  const original = document(frame({ children: [rectangle({ x: 1e20 })] }), rectangle({ id: "other" }));
  const history = createHistory(original, true);
  assert.equal(commit(history, success(moveNodes(original, ["rectangle"], 1, 0))), history);
});
