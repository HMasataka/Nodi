import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test, vi } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNodes } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { maskText } from "../src/document/masks.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document as documentOf, frame, nodeOf, path, rectangle, success, text } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const photo = rectangle({ id: "photo", width: 100, height: 100, style: { fill: "#336699", stroke: null } });
const hole = path({ id: "hole", isMask: true, fillRule: "evenodd" });
const word = text({ id: "word", isMask: true, content: "形", x: 5, y: 6, style: { color: "#ff0000", stroke: { color: "#00ff00", width: 4 } } });
const png = async (children: Parameters<typeof frame>[0], commands: Parameters<typeof fakeCanvas>[0]) => {
  const { environment } = fakeCanvas(commands);
  success(await renderSingleFramePng(frame({ clipContent: false, style: { fill: null, stroke: null }, ...children }), environment));
};
const markup = (nodes: Parameters<typeof CanvasNodes>[0]["nodes"], selectedId: string | null = null) => {
  const { canvas } = fakeCanvas();
  vi.stubGlobal("document", { createElement: () => canvas });
  try { return renderToStaticMarkup(<CanvasNodes nodes={nodes} selectedId={selectedId} interaction={canvasInteraction} />); }
  finally { vi.unstubAllGlobals(); }
};

test("パスのマスクは、塗りの規則の穴も含めて切り抜く", async () => {
  const rules: unknown[] = [];
  await png({ children: [hole, photo] }, { clip: (rule: unknown) => { if (rule) rules.push(rule); } });
  assert.deepEqual(rules, ["evenodd"]);
  assert.match(markup([hole, photo]), /clip-path:path\(evenodd, &quot;M/);
  assert.match(markup([{ ...hole, fillRule: "nonzero" }, photo]), /clip-path:path\(&quot;M/);
});

test("文字のマスクは、PNG では文字の形を中身に合成し、色と縁取りを使わない", async () => {
  const drawn: unknown[] = [];
  await png({ children: [word, photo] }, {
    fillText(value: string) { drawn.push([value, this.fillStyle]); },
    strokeText: () => { drawn.push("stroke"); },
    drawImage() { drawn.push(this.globalCompositeOperation); },
  });
  assert.deepEqual(drawn.slice(0, 2), [["形", "#000000"], "destination-in"]);
  assert.ok(!drawn.includes("stroke"));
  assert.deepEqual(maskText({ ...word, marks: [{ start: 0, end: 1, color: "#ffffff", underline: true, code: true, fontSize: 20 }] }).marks, [{ start: 0, end: 1, fontFamily: "monospace", fontSize: 20 }]);
});

test("文字のマスクは、編集画面では SVG の文字で切り抜き、選んでいるときだけ輪郭を出す", () => {
  assert.match(markup([word, photo]), /<clipPath id="(mask-[^"]+)-box"><rect[^>]*><\/rect><\/clipPath><clipPath id="\1" transform="matrix\(1 0 0 1 5 6\)" clip-path="url\(#\1-box\)"><text[^>]*>形<\/text><\/clipPath>.*clip-path:url\(#\1\)/);
  assert.doesNotMatch(markup([word, photo]), /canvas-mask"/);
  assert.match(markup([word, photo], "word"), /<text fill="none" stroke="currentColor"/);
});

test("MCP・Undo・保存と再読込で保たれ、外すと属性を持たない", () => {
  for (const node of [path({ id: "mask" }), text({ id: "mask" })]) {
    const editor = agentEditor(documentOf(node));
    const request = (isMask: boolean) => responseData(dispatchAgentRequest(editor.api, "set_mask", { id: "mask", isMask })).isMask;
    assert.equal(request(true), true);
    assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
    assert.deepEqual(undo(editor.history).present.children[0], node);
    assert.equal(request(false), false);
    assert.deepEqual(nodeOf(editor.document.children[0], node.type), node);
  }
});
