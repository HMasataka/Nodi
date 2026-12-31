import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { agentEditor } from "./support/agentEditor.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { FrameLayoutEditor } from "../src/pages/editor/components/molecules/FrameLayoutEditor/FrameLayoutEditor.tsx";
import type { FrameNode } from "../src/document/types.ts";
import { noOperation } from "./support/handlers.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { document, frame, nodeOf, rectangle, success } from "./support/factories.ts";
import { findNode, setFrameLayout } from "../src/document/commands/index.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const box = (id: string, width: number, height = 20, fields = {}) => rectangle({ id, width, height, ...fields });
const fill = (id: string, min?: number, max?: number) => box(id, 10, 20, { widthConstraint: { mode: "fill", ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) } });
const wrapped = (fields: Partial<Omit<FrameNode, "style" | "padding">> & { padding?: number }) =>
  frame({ id: "list", width: 300, height: 200, layoutMode: "horizontal", layoutWrap: true, gap: 10, ...fields });
const resolve = (node: FrameNode) => nodeOf(resolveDocumentLayout(document(node)).children[0], "frame");
const places = (node: FrameNode) => resolve(node).children.map(({ x, y, width, height }) => [x, y, width, height]);

test("幅に入らない子を次の行へ折り返し、幅を変えると行ごとの数が変わる", () => {
  const children = [box("a", 100), box("b", 100, 40), box("c", 100)];
  assert.deepEqual(places(wrapped({ children })), [[0, 0, 100, 20], [110, 0, 100, 40], [0, 50, 100, 20]]);
  assert.deepEqual(places(wrapped({ children, width: 320 })).map(([, y]) => y), [0, 0, 0]);
  assert.deepEqual(places(wrapped({ children, width: 100 })).map(([, y]) => y), [0, 30, 80]);
  assert.deepEqual(places(wrapped({ children, width: 50 })).map(([, y]) => y), [0, 30, 80], "枠より広い子も1つずつ置く");
  assert.deepEqual(places(wrapped({ children, layoutMode: "vertical", gap: 0 })).map(([, y]) => y), [0, 20, 60], "縦並びでは折り返さない");
});

test("行の間隔は gap と別に指定でき、内容に合わせる高さは行数に追従する", () => {
  const list = wrapped({ padding: 5, rowGap: 4, heightConstraint: { mode: "hug" }, children: [box("a", 200), box("b", 200), box("c", 200)] });
  assert.deepEqual(places(list).map(([, y]) => y), [5, 29, 53]);
  assert.equal(resolve(list).height, 5 + 20 * 3 + 4 * 2 + 5);
  assert.equal(resolve({ ...list, width: 430 }).height, 5 + 20 * 2 + 4 + 5);
  assert.equal(resolve({ ...list, rowGap: undefined }).height, 5 + 20 * 3 + 10 * 2 + 5);
});

test("伸縮の子は最小の幅で入る行を決め、その行の余った幅まで伸びる", () => {
  assert.deepEqual(places(wrapped({ children: [fill("a", 120), fill("b", 120), fill("c", 120)] })), [[0, 0, 145, 20], [155, 0, 145, 20], [0, 30, 300, 20]]);
  assert.deepEqual(places(wrapped({ children: [fill("a", 200), fill("b", 20)] })).map(([, , width]) => width), [200, 90], "最小の幅が違っても行からはみ出さない");
  assert.deepEqual(places(wrapped({ children: [fill("a", 20, 50), fill("b", 20)] })).map(([, , width]) => width), [50, 240]);
  assert.deepEqual(resolve(wrapped({ children: [fill("a", 120)] })).children[0].widthConstraint, { mode: "fill", min: 120 });
});

test("揃えは行の中と行のまとまりに効き、高さが伸縮の子は行の高さまで伸びる", () => {
  const children = [box("a", 100, 20), box("b", 100, 40), box("c", 100, 20)];
  assert.deepEqual(places(wrapped({ children, alignItems: "center" })).map(([, y]) => y), [75, 65, 115]);
  assert.deepEqual(places(wrapped({ children, alignItems: "end" })).map(([, y]) => y), [150, 130, 180]);
  const stretched = box("fill", 100, 20, { heightConstraint: { mode: "fill" } });
  assert.deepEqual(places(wrapped({ children: [box("a", 100, 40), stretched, box("c", 100, 30)] })).map(([, , , height]) => height), [40, 40, 30]);
  for (const alignItems of ["start", "center", "end", "baseline"] as const) {
    const single = { alignItems, children: [box("a", 100, 20), box("b", 100, 40), { ...stretched, width: 60 }] };
    if (alignItems !== "start") single.children.pop();
    assert.deepEqual(places(wrapped({ ...single, height: alignItems === "start" ? 40 : 200 })), places(wrapped({ ...single, height: alignItems === "start" ? 40 : 200, layoutWrap: false })), `1行に収まれば折り返さない並びと同じ: ${alignItems}`);
  }
  assert.deepEqual(places(wrapped({ children: [stretched] })), [[0, 0, 100, 200]]);
});

test("折り返しと行の間隔を MCP で設定でき、保存しても保たれる", () => {
  const editor = agentEditor(document(frame({ id: "list", layoutMode: "horizontal", gap: 8 })));
  assert.equal(dispatchAgentRequest(editor.api, "set_frame_layout", { id: "list", layoutWrap: true, rowGap: 4 }).ok, true);
  const element = success(editor.api.getElement("list"));
  assert.deepEqual([element.layoutWrap, element.rowGap], [true, 4]);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  const reset = success(setFrameLayout(editor.document, "list", { rowGap: null }));
  assert.equal("rowGap" in nodeOf(findNode(reset, "list"), "frame"), false);
  assert.equal(setFrameLayout(editor.document, "list", { rowGap: -1 }).type, "Failure");
});

test("折り返しは横並びだけに出し、行間は折り返すときだけ出す", () => {
  const labels = (fields: Partial<FrameNode>) => {
    const markup = renderToStaticMarkup(<FrameLayoutEditor node={{ ...frame({ layoutMode: "horizontal", gap: 8 }), ...fields }} onChange={noOperation} />);
    return [markup.includes("折り返す"), markup.includes("行間")];
  };
  assert.deepEqual(labels({}), [true, false]);
  assert.deepEqual(labels({ layoutWrap: true }), [true, true]);
  assert.deepEqual(labels({ layoutMode: "vertical", layoutWrap: true }), [false, false]);
});
