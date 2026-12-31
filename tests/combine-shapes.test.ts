import assert from "node:assert/strict";
import { test } from "vitest";

import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { nodeTransform } from "../src/document/transform.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { combineIssue, combineShapes } from "../src/document/commands/index.ts";
import { document, ellipse, failure, frame, instance, nodeOf, path, rectangle, success } from "./support/factories.ts";
import type { DocumentNode, ShapeOperation } from "../src/document/types.ts";
import { FillRule, PathBoolean, PathBooleanOperation, pathFromPathData, pathToPathData } from "path-bool";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";
import { pathToString, transformPath, vectorShape } from "../src/document/shapePath.ts";

const combine = (nodes: DocumentNode[], operation: ShapeOperation) => {
  const result = success(combineShapes(document(...nodes), nodes.map((node) => node.id), operation));
  return { ...result, box: [result.node.x, result.node.y, result.node.width, result.node.height].map((value) => Math.round(value * 100) / 100) };
};
/** 点が、できたパスの塗りの中にあるか。小さな四角との重なりで調べる。 */
function contains(node: ReturnType<typeof combine>["node"], x: number, y: number) {
  const outline = pathToString(transformPath(vectorShape(node, () => "").fill, nodeTransform(node)));
  const read = (data: string, fillRule: FillRule) => ({ path: [...pathFromPathData(data)], fillRule });
  const shared = new PathBoolean([read(outline, FillRule.EvenOdd), read(`M${x} ${y}h.1v.1h-.1Z`, FillRule.NonZero)]).get(PathBooleanOperation.Intersection);
  return shared.map((item) => pathToPathData(item)).join("") !== "";
}
const back = rectangle({ id: "back", name: "券", x: 10, y: 20, width: 100, height: 60, style: { fill: "#ff0000", stroke: null } });
const notch = ellipse({ id: "notch", x: 100, y: 40, width: 20, height: 20 });

test("合体・型抜き・交差で、輪郭と大きさが決まる", () => {
  assert.deepEqual(combine([back, notch], "union").box, [10, 20, 110, 60]);
  const ticket = combine([back, notch], "subtract");
  assert.deepEqual(ticket.box, [10, 20, 100, 60]);
  assert.deepEqual([contains(ticket.node, 104, 50), contains(ticket.node, 104, 25), contains(ticket.node, 115, 50)], [false, true, false]);
  assert.deepEqual(combine([back, notch], "intersect").box, [100, 40, 10, 20]);
  assert.ok(ticket.node.commands.some((command) => command.kind === "cubic"), "曲線は曲線のまま残る");
});

test("内側を抜くと穴になり、穴のある形をさらに合成しても穴が残る", () => {
  const ring = combine([back, ellipse({ id: "hole", x: 40, y: 30, width: 40, height: 40 })], "subtract").node;
  assert.deepEqual([contains(ring, 60, 50), contains(ring, 20, 30)], [false, true]);
  const joined = combine([ring, rectangle({ id: "side", x: 105, y: 20, width: 30, height: 10 })], "union").node;
  assert.deepEqual([contains(joined, 60, 50), contains(joined, 130, 25)], [false, true]);
});

test("回転・反転した形と、開いたパス、角丸も見た目どおりに合成する", () => {
  // 100×20 を 90 度回すと、中心 (60, 50) の 20×100 になる。
  assert.deepEqual(combine([back, rectangle({ id: "bar", x: 10, y: 40, width: 100, height: 20, rotation: 90 })], "union").box, [10, 0, 100, 100]);
  // 左上だけが角丸の矩形を左右に反転すると、右上が丸くなる。
  const corner = rectangle({ id: "corner", x: 0, y: 0, width: 40, height: 40, flipX: true, style: { cornerRadii: { topLeft: 20, topRight: 0, bottomRight: 0, bottomLeft: 0 } } });
  const flipped = combine([corner, rectangle({ id: "low", x: 0, y: 30, width: 40, height: 20 })], "union").node;
  assert.deepEqual([contains(flipped, 1, 1), contains(flipped, 38.5, 1)], [true, false]);
  const open = path({ id: "open", x: 0, y: 0, width: 100, height: 100, commands: [{ kind: "move", x: 0, y: 0 }, { kind: "line", x: 1, y: 0 }, { kind: "line", x: 0, y: 1 }] });
  assert.deepEqual(combine([open, rectangle({ id: "cover", x: 0, y: 0, width: 50, height: 50 })], "intersect").box, [0, 0, 50, 50]);
});

test("塗り・線・効果・名前・重なり順は一番下の図形を引き継ぐ。指定した順は関係ない", () => {
  const bottom = { ...back, opacity: 0.5, blendMode: "multiply" as const };
  const root = frame({ children: [rectangle({ id: "first" }), bottom, rectangle({ id: "between" }), notch, rectangle({ id: "last" })] });
  const { document: combined, node } = success(combineShapes(document(root), ["notch", "back"], "subtract"));
  assert.deepEqual([node.name, node.style.fill, node.opacity, node.blendMode], ["券", "#ff0000", 0.5, "multiply"]);
  assert.deepEqual(nodeOf(combined.children[0], "frame").children.map((child) => child.id), ["first", node.id, "between", "last"]);
  assert.deepEqual(success(parseDocument(success(serializeDocument(combined)))), combined);
});

test("合成できない組み合わせは、理由を返す", () => {
  const issue = (nodes: DocumentNode[], ids = nodes.map((node) => node.id)) => combineIssue(document(...nodes), ids);
  assert.match(issue([back])!, /2つ以上/);
  assert.match(issue([back, frame({ id: "page" })])!, /矩形・楕円・パス/);
  assert.match(issue([back, frame({ id: "page", children: [notch] })], ["back", "notch"])!, /同じ親/);
  assert.match(issue([frame({ layoutMode: "vertical", children: [back, notch] })], ["back", "notch"])!, /自動レイアウト/);
  assert.match(issue([back, { ...notch, isMask: true }])!, /マスク/);
  assert.match(issue([instance({ slots: { one: [back], two: [notch] } })], ["back", "notch"])!, /同じ親/);
  assert.equal(issue([instance({ slots: { one: [back, notch] } })], ["back", "notch"]), null);
  assert.match(failure(combineShapes(document(back, { ...notch, x: 300 }), ["back", "notch"], "intersect")).message, /何も残りません/);
});

test("MCP から合成でき、Undo で元の図形に戻る", () => {
  const original = document(back, notch);
  const editor = agentEditor(original);
  const created = responseData(dispatchAgentRequest(editor.api, "combine_shapes", { ids: ["back", "notch"], operation: "union" }));
  assert.equal(created.type, "path");
  assert.deepEqual(editor.document.children.map((node) => node.id), [created.id]);
  assert.deepEqual(undo(editor.history).present, original);
  assert.equal(dispatchAgentRequest(editor.api, "combine_shapes", { ids: [created.id], operation: "union" }).ok, false);
});
