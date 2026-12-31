import assert from "node:assert/strict";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { agentEditor } from "./support/agentEditor.ts";
import { canvasInteraction } from "./support/handlers.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { pathToString } from "../src/document/shapePath.ts";
import { borderClip, borderPaths } from "../src/document/borderPath.ts";
import { corners, document, ellipse, frame, mistyped, nodeOf, rectangle, resolveHex, success } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";
import { setBorder, setFrameStyle, setNodeStyle } from "../src/document/commands/index.ts";

const border = {
  top: { color: "#112233", width: 2 }, right: { color: "#223344", width: 3 },
  bottom: { color: "#334455", width: 4 }, left: { color: "#445566", width: 5 },
};

test("四辺をそれぞれ異なる内側台形にし、省略・幅0の辺は描かない", () => {
  assert.deepEqual(borderPaths(20, 10, { border, cornerRadii: corners(0) }, resolveHex).map(({ side, color, commands }) => [side, color, pathToString(commands)]), [
    ["top", "#112233", "M 0 0 L 20 0 L 17 2 L 5 2 Z"],
    ["right", "#223344", "M 20 0 L 20 10 L 17 6 L 17 2 Z"],
    ["bottom", "#334455", "M 20 10 L 0 10 L 5 6 L 17 6 Z"],
    ["left", "#445566", "M 0 10 L 0 0 L 5 2 L 5 6 Z"],
  ]);
  assert.deepEqual(borderPaths(20, 10, { border: { right: border.right, top: { color: "#ffffff", width: 0 } }, cornerRadii: corners(0) }, resolveHex).map(({ side }) => side), ["right"]);
  assert.equal(pathToString(borderPaths(10, 10, { border: { top: border.top, bottom: { ...border.bottom, width: 12 } }, cornerRadii: corners(0) }, resolveHex)[0].commands), "M 0 0 L 10 0 L 10 1.667 L 0 1.667 Z");
});

test("保存時に空の辺線を省略し、片辺と既存の均一線を保持する", () => {
  const original = document(frame(), rectangle({ style: { cornerRadii: corners(0), border: { top: border.top } } }));
  const serialized = success(serializeDocument(original));
  const wire = JSON.parse(serialized);
  assert.equal(wire.version, 1);
  assert.equal(wire.children[0].style.border, undefined);
  assert.deepEqual(wire.children[1].style.border, { top: border.top });
  assert.deepEqual(wire.children[1].style.stroke, nodeOf(original.children[1], "rectangle").style.stroke);
  assert.deepEqual(success(parseDocument(serialized)), original);
  assert.deepEqual(nodeOf(success(parseDocument(JSON.stringify({ version: 1, children: [{ ...wire.children[0], style: { fill: null } }] }))).children[0], "frame").style.border, {});
});

test("角丸に沿って描き、線が反対側の角丸に届くときだけ外側の形で切り抜く", () => {
  const rounded = { border: { top: border.top }, cornerRadii: corners(8) };
  // 隣の辺に線がないときは、角丸の始まりに向けて細くなる。
  assert.equal(pathToString(borderPaths(40, 30, rounded, resolveHex)[0].commands), "M 0 8 A 8 8 0 0 1 8 0 L 32 0 A 8 8 0 0 1 40 8 L 40 8 A 8 6 0 0 0 32 2 L 8 2 A 8 6 0 0 0 0 8 Z");
  // 太さが半径以上なら、内側の角は丸めない。
  const thick = pathToString(borderPaths(40, 30, { border: { top: { ...border.top, width: 10 }, left: { ...border.left, width: 10 } }, cornerRadii: corners(8) }, resolveHex)[0].commands);
  assert.match(thick, /L 10 10 Z$/);
  assert.equal(borderClip(40, 30, rounded), null);
  assert.equal(borderClip(40, 30, { border: { top: { ...border.top, width: 25 } }, cornerRadii: corners(0) }), null);
  assert.ok(borderClip(40, 30, { border: { top: { ...border.top, width: 25 } }, cornerRadii: corners(8) }));
});

test("角丸と辺線を一緒に指定でき、保存と再読込で保たれる", () => {
  const edited = success(setBorder(document(rectangle({ style: { cornerRadii: corners(6) } }), frame({ id: "frame" })), "rectangle", { top: border.top }));
  const framed = success(setFrameStyle(success(setBorder(edited, "frame", border)), "frame", { cornerRadii: corners(1) }));
  assert.deepEqual(success(parseDocument(success(serializeDocument(framed)))), framed);
});

test("楕円と不正な辺をコマンドと永続化で拒否する", () => {
  const doc = document(rectangle(), frame({ id: "frame" }));
  const flat = success(setNodeStyle(doc, "rectangle", { cornerRadii: corners(0) }));
  const edited = success(setBorder(flat, "rectangle", { top: border.top }));
  assert.deepEqual(nodeOf(success(setBorder(edited, "rectangle", {})).children[0], "rectangle").style.border, {});
  for (const invalid of [{ top: { color: "red", width: 2 } }, { left: { color: "#ffffff", width: -1 } }, { top: { color: "#ffffff", width: Infinity } }, { diagonal: border.top }]) {
    assert.equal(setBorder(flat, "rectangle", mistyped(invalid)).type, "Failure");
    assert.equal(parseDocument(JSON.stringify({ version: 1, children: [{ ...flat.children[0], style: { ...nodeOf(flat.children[0], "rectangle").style, border: invalid } }] })).type, "Failure");
  }
  const ellipseWire = { ...flat.children[0], type: "ellipse", style: { fill: null, stroke: null, border } };
  assert.equal(setBorder(document(ellipse()), "ellipse", border).type, "Failure");
  assert.equal(setNodeStyle(document(ellipse()), "ellipse", { border }).type, "Failure");
  assert.equal(parseDocument(JSON.stringify({ version: 1, children: [ellipseWire] })).type, "Failure");
});

test("SVG の辺色とパスは PNG と同じ順で、フレームの子要素より上に描かれる", async () => {
  const child = rectangle({ id: "child", style: { fill: "#abcdef", stroke: null, cornerRadii: corners(0), border } });
  const root = frame({ width: 20, height: 10, style: { fill: "#ffffff", stroke: { color: "#000000", width: 1 }, border }, children: [child] });
  const svg = renderToStaticMarkup(<CanvasNode node={root} selectedId={null} interaction={canvasInteraction} />);
  assert.ok(svg.indexOf("frame-contents") < svg.lastIndexOf("canvas-border"));
  for (const edge of borderPaths(20, 10, { border, cornerRadii: corners(0) }, resolveHex)) assert.ok(svg.includes(`d="${pathToString(edge.commands)}" fill="${edge.color}"`));
  const calls: unknown[][] = [];
  const { environment } = fakeCanvas({
    moveTo(x: number, y: number) { calls.push(["move", x, y]); },
    lineTo(x: number, y: number) { calls.push(["line", x, y]); },
    fill() { calls.push(["fill", this.fillStyle]); },
    stroke() { calls.push(["stroke", this.strokeStyle]); } });
  success(await renderSingleFramePng(root, environment));
  const colors = calls.filter(([kind]) => kind === "fill" || kind === "stroke").map(([, color]) => color);
  assert.deepEqual(colors, ["#ffffff", "#000000", "#abcdef", ...Object.values(border).map((edge) => edge.color), ...Object.values(border).map((edge) => edge.color)]);
  assert.ok(calls.some(([kind, x, y]) => kind === "line" && x === 17 && y === 2));
});

test("MCP set_border は矩形・フレームだけに適用して参照にも反映する", () => {
  const editor = agentEditor(document(rectangle({ style: { cornerRadii: corners(0) } }), frame()));
  const { api } = editor;
  const response = dispatchAgentRequest(api, "set_border", { id: "rectangle", border: { top: border.top } });
  assert.equal(response.ok, true);
  assert.deepEqual(success(api.getElement("rectangle")).border, { top: border.top });
  assert.equal(dispatchAgentRequest(api, "set_border", { id: "frame", border: border }).ok, true);
  assert.equal(dispatchAgentRequest(api, "set_border", { id: "rectangle", border: { top: { color: "red", width: 1 } } }).ok, false);
  assert.equal(dispatchAgentRequest(api, "set_border", { id: "rectangle", border: { diagonal: border.top } }).ok, false);
  assert.deepEqual(nodeOf(editor.document.children[0], "rectangle").style.border, { top: border.top });
});
