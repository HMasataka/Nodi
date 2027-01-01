import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector";
import { patchTextMarks } from "../src/document/textMarks.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { textMarkStyle } from "../src/pages/editor/canvasStyles.ts";
import type { TextNode } from "../src/document/types.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { canvasInteraction, inspectorHandlers } from "./support/handlers.ts";
import { document, frame, nodeOf, success, text } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const both = { start: 0, end: 2, underline: true as const, strikethrough: true as const };
const label = (style: Partial<TextNode["style"]> = {}) => nodeOf(text({ id: "label", width: 100, height: 60, content: "¥980", marks: [both], style: { fontSize: 32, lineHeight: 1, color: "#112233", ...style } }), "text");

test("下線と取り消し線は同時に付き、片方だけ外せる", () => {
  const marks = patchTextMarks([{ start: 0, end: 4, underline: true }], 0, 2, { strikethrough: true });
  assert.deepEqual(marks, [both, { start: 2, end: 4, underline: true }]);
  assert.deepEqual(patchTextMarks(marks, 0, 4, { underline: false }), [{ start: 0, end: 2, strikethrough: true }]);
  assert.equal(textMarkStyle(label(), both, String).textDecorationLine, "underline line-through");
});

test("PNG では、文字の色で、文字サイズに合わせた太さの線を文字の中ほどに引く", async () => {
  const lines = async (node: TextNode) => {
    const drawn: number[][] = [];
    const { environment } = fakeCanvas({ measureText: (value: string) => ({ width: value.length * 10, fontBoundingBoxAscent: 24, fontBoundingBoxDescent: 8 }),
      fillRect: (...values: number[]) => { drawn.push(values); } });
    success(await renderSingleFramePng(frame({ width: 200, height: 100, style: { fill: null, stroke: null }, children: [node] }), environment));
    return drawn;
  };
  // 基準線は余白 2 + 24。取り消し線の上端はそこから 24 / 3 だけ上。先に下線を引く。
  assert.deepEqual(await lines(label()), [[2, 27, 20, 2], [2, 18, 20, 2]]);
  assert.deepEqual((await lines(label({ writingMode: "vertical" }))).map(([, , width]) => width), [2]);
  assert.match(renderToStaticMarkup(<CanvasNode node={label({ writingMode: "vertical" })} selectedId={null} interaction={canvasInteraction} />), /<line[^>]*stroke-width="2"/);
});

test("プロパティのボタン、MCP、Undo、保存と再読込で使える", () => {
  const editor = agentEditor(document(nodeOf(text({ id: "label", content: "¥980" }), "text")));
  assert.match(renderToStaticMarkup(<Inspector {...inspectorHandlers} selected={label()} />), /aria-label="取り消し線"/);
  const request = (marks: object[]) => dispatchAgentRequest(editor.api, "set_text_marks", { id: "label", marks });
  assert.deepEqual(responseData(request([both])).marks, [both]);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal(nodeOf(undo(editor.history).present.children[0], "text").marks, undefined);
  assert.equal(request([{ ...both, strikethrough: false }]).ok, false);
});
