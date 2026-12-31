import assert from "node:assert/strict";
import { test } from "vitest";

import { agentEditor } from "./support/agentEditor.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { FrameLayoutEditor } from "../src/pages/editor/components/molecules/FrameLayoutEditor/FrameLayoutEditor.tsx";
import type { FrameLayoutPatch } from "../src/document/commands/index.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { deleteNode, findNode, setFrameLayout } from "../src/document/commands/index.ts";
import { document, frame, mistyped, nodeOf, rectangle, success } from "./support/factories.ts";
import { fakeEvent, mount } from "./support/mount.ts";
import type { FrameNode, GridColumn } from "../src/document/types.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const box = (id: string, width = 20, height = 20, fields = {}) => rectangle({ id, width, height, ...fields });
const stretch = { widthConstraint: { mode: "fill" as const }, heightConstraint: { mode: "fill" as const } };
const grid = (fields: Partial<Omit<FrameNode, "style" | "padding">> & { padding?: number }) =>
  frame({ id: "grid", width: 320, height: 200, layoutMode: "grid", gap: 10, ...fields });
const resolve = (node: FrameNode) => nodeOf(resolveDocumentLayout(document(node)).children[0], "frame");
const places = (node: FrameNode) => resolve(node).children.map(({ x, y, width, height }) => [x, y, width, height]);

test("子を左上から行ごとに置き、固定・割合・内容の列幅と行の間隔に従う", () => {
  const gridColumns: GridColumn[] = [{ mode: "fixed", size: 60 }, { mode: "hug" }, { mode: "fill" }, { mode: "fill", size: 2 }];
  // 残りは 320 − 余白 10 − 固定 60 − 内容 40 − 間隔 30 = 180 で、1 対 2 に分ける。
  const children = [box("a"), box("b", 40, 30), box("c"), box("d", 10, 10, { widthConstraint: { mode: "fill" } }), box("e"), box("f")];
  assert.deepEqual(places(grid({ padding: 5, rowGap: 4, gridColumns, children })),
    [[5, 5, 20, 20], [75, 5, 40, 30], [125, 5, 20, 20], [195, 5, 120, 10], [5, 39, 20, 20], [75, 39, 20, 20]]);
  assert.deepEqual(places(grid({ children: [box("a"), box("b"), box("c")] })).map(([x, y]) => [x, y]), [[0, 0], [165, 0], [0, 30]], "列を指定しなければ同じ幅の2列");
});

test("子を削除すると、残りの子を詰めて並べ直す", () => {
  const before = document(grid({ children: [box("a"), box("b"), box("c")] }));
  const after = nodeOf(resolveDocumentLayout(success(deleteNode(before, "a"))).children[0], "frame");
  assert.deepEqual(after.children.map(({ id, x, y }) => [id, x, y]), [["b", 0, 0], ["c", 165, 0]]);
});

test("伸縮の子は列の幅と行の高さまで伸び、余った高さは伸縮の子だけの行で分ける", () => {
  const cells = ["a", "b", "c", "d"].map((id) => box(id, 20, 20, stretch));
  assert.deepEqual(places(grid({ children: cells })), [[0, 0, 155, 95], [165, 0, 155, 95], [0, 105, 155, 95], [165, 105, 155, 95]]);
  assert.deepEqual(places(grid({ children: cells, gridRowHeight: 30 })).map(([, y, , height]) => [y, height]), [[0, 30], [0, 30], [40, 30], [40, 30]]);
  assert.deepEqual(places(grid({ children: [box("a", 20, 50), box("b", 20, 20, stretch)] }))[1], [165, 0, 155, 50]);
  assert.deepEqual(resolve(grid({ children: cells })).children[0].widthConstraint, { mode: "fill" });
});

test("揃えは行の中の縦、配分は列の中の横の位置を決める", () => {
  const children = [box("a", 20, 20), box("b", 40, 60)];
  assert.deepEqual(places(grid({ children, alignItems: "center", justifyContent: "center" })), [[67.5, 20, 20, 20], [222.5, 0, 40, 60]]);
  assert.deepEqual(places(grid({ children, alignItems: "end", justifyContent: "end" })), [[135, 40, 20, 20], [280, 0, 40, 60]]);
  assert.deepEqual(places(grid({ children, alignItems: "baseline", justifyContent: "space-between" })), [[0, 40, 20, 20], [165, 0, 40, 60]]);
});

test("内容に合わせるフレームは、列と行の合計の大きさになる", () => {
  const hug = { widthConstraint: { mode: "hug" as const }, heightConstraint: { mode: "hug" as const }, padding: 5 };
  const children = [box("a", 30, 20), box("b", 80, 40), box("c", 20, 20)];
  const fractions = resolve(grid({ ...hug, gridColumns: [{ mode: "fill" }, { mode: "fill", size: 2 }], children }));
  assert.deepEqual([fractions.width, fractions.height], [5 + 40 + 10 + 80 + 5, 5 + 40 + 10 + 20 + 5], "割合を保ったまま内容が収まる幅");
  const fixed = resolve(grid({ ...hug, gridColumns: [{ mode: "fixed", size: 60 }], gridRowHeight: 30, children: [box("a", 20, 20, stretch), box("b")] }));
  assert.deepEqual([fixed.width, fixed.height, fixed.children[0].width, fixed.children[0].height], [70, 80, 60, 30], "決まった幅と高さの枠には伸縮の子も伸びる");
});

test("グリッドを折り返しの横並びに変えても、行の高さの設定は残るだけで効かない", () => {
  const list = grid({ layoutMode: "horizontal", layoutWrap: true, gridRowHeight: 100, children: [box("a", 200), box("b", 200)] });
  assert.deepEqual(places(list).map(([, y]) => y), [0, 30]);
});

test("列と行の高さを MCP で設定でき、保存しても保たれ、不正な列は拒否する", () => {
  const editor = agentEditor(document(frame({ id: "grid" })));
  const gridColumns: GridColumn[] = [{ mode: "fixed", size: 80 }, { mode: "fill", size: 2 }, { mode: "hug" }];
  assert.equal(dispatchAgentRequest(editor.api, "set_frame_layout", { id: "grid", layoutMode: "grid", gridColumns, gridRowHeight: 40 }).ok, true);
  const element = success(editor.api.getElement("grid"));
  assert.deepEqual([element.gridColumns, element.gridRowHeight], [gridColumns, 40]);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal(success(setFrameLayout(editor.document, "grid", { gridColumns: structuredClone(gridColumns) })), editor.document, "同じ列なら文書を変えない");
  const reset = nodeOf(findNode(success(setFrameLayout(editor.document, "grid", { gridColumns: null, gridRowHeight: null })), "grid"), "frame");
  assert.deepEqual(["gridColumns" in reset, "gridRowHeight" in reset], [false, false]);
  for (const invalid of [[], [{ mode: "fixed" }], [{ mode: "fixed", size: 0 }], [{ mode: "hug", size: 1 }], [{ mode: "auto" }], [null], Array.from({ length: 101 }, () => ({ mode: "fill" }))]) {
    assert.equal(setFrameLayout(editor.document, "grid", { gridColumns: mistyped(invalid) }).type, "Failure");
    assert.equal(dispatchAgentRequest(editor.api, "set_frame_layout", { id: "grid", gridColumns: invalid }).ok, false);
  }
});

test("列数を増やすと最後の列と同じ幅の列を足し、列ごとに幅の決め方を変えられる", async () => {
  const patches: FrameLayoutPatch[] = [];
  const node = grid({ gridColumns: [{ mode: "hug" }, { mode: "fixed", size: 80 }] });
  const page = await mount(() => <FrameLayoutEditor node={node} onChange={(patch) => { patches.push(patch); }} />);
  const label = page.all((element) => element.tagName === "label" && element.textContent === "列数")[0];
  const count = page.all((element) => element.props.id === label.props.htmlFor)[0];
  await page.act(() => count.props.onChange(fakeEvent(count, { currentTarget: { value: "3" } })));
  await page.act(() => count.props.onBlur(fakeEvent(count)));
  const mode = page.get("列2の幅の決め方");
  await page.act(() => mode.props.onChange(fakeEvent(mode, { currentTarget: { value: "fill" } })));
  assert.deepEqual(patches, [
    { gridColumns: [{ mode: "hug" }, { mode: "fixed", size: 80 }, { mode: "fixed", size: 80 }] },
    { gridColumns: [{ mode: "hug" }, { mode: "fill" }] },
  ]);
  assert.equal(page.has("列1の幅"), false, "内容に合わせる列には数の欄を出さない");
});
