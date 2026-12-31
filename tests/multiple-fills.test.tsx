import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test, vi } from "vitest";

import { applyOverride } from "../src/document/overrides.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { ellipseShape } from "../src/document/shapePath.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { FillListEditor } from "../src/pages/editor/components/molecules/FillEditor";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector";
import { inspectorHandlers } from "./support/handlers.ts";
import { mapDocumentColors } from "../src/document/colorRef.ts";
import { mount } from "./support/mount.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { ShapeSvg } from "../src/pages/editor/components/molecules/CanvasNode/ShapeSvg.tsx";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document as documentOf, ellipse, frame, nodeOf, rectangle, resolveHex, success } from "./support/factories.ts";
import type { Fill, LinearFill, PatternFill } from "../src/document/types.ts";
import { fillOf, fillPaints } from "../src/document/fill.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const gradient: LinearFill = { type: "linear", start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, stops: [{ position: 0, color: "#ff0000" }, { position: 1, color: "#0000ff" }] };
const pattern: PatternFill = { type: "pattern", pattern: "lines", spacing: 10, size: 1, angle: 0, color: "#00ff00", background: null };
const stacked: Fill = ["#00000033", pattern, gradient];
const box = (fill: Fill) => rectangle({ id: "box", width: 40, height: 20, style: { fill, stroke: null } });

test("前の塗りほど上に描く。編集画面と PNG の順は同じ", async () => {
  const markup = renderToStaticMarkup(<ShapeSvg shape={ellipseShape(40, 20, { fill: stacked, stroke: null }, resolveHex)} gradientId="g" width={40} height={20} />);
  assert.match(markup, /<linearGradient id="g".*fill="url\(#g\)".*<clipPath id="g-1">.*stroke="#00ff00".*fill="#00000033"/);
  const drawn: unknown[] = [];
  const { environment } = fakeCanvas({
    createLinearGradient: () => ({ name: "gradient", addColorStop() {} }),
    fill() { drawn.push(this.fillStyle.name ?? this.fillStyle); },
    stroke() { drawn.push(this.strokeStyle); },
  });
  success(await renderSingleFramePng(frame({ width: 40, height: 20, style: { fill: null, stroke: null }, children: [box(stacked)] }), environment));
  assert.deepEqual(drawn, ["gradient", "#00ff00", "#00000033"]);
});

test("塗りが1つなら配列にせず、なければ null にする", () => {
  assert.deepEqual([fillOf([]), fillOf(["#ffffff"]), fillOf([gradient, "#ffffff"])], [null, "#ffffff", [gradient, "#ffffff"]]);
  assert.deepEqual([fillPaints(null), fillPaints("#ffffff"), fillPaints(stacked)], [[], ["#ffffff"], stacked]);
});

test("MCP・Undo・保存と再読込で保たれ、上書きは配列全体を置き換える", () => {
  const editor = agentEditor(documentOf(box("#ffffff")));
  const request = (fill: unknown) => dispatchAgentRequest(editor.api, "set_shape_style", { id: "box", fill });
  const fillIn = (response: ReturnType<typeof request>) => (responseData(response).style as { fill: Fill }).fill;
  assert.deepEqual(fillIn(request(stacked)), stacked);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.deepEqual(nodeOf(mapDocumentColors(editor.document, (color) => color === "#00000033" ? "#111111" : color).children[0], "rectangle").style.fill, ["#111111", pattern, gradient]);
  assert.equal(nodeOf(undo(editor.history).present.children[0], "rectangle").style.fill, "#ffffff");
  assert.equal(fillIn(request(["#123456"])), "#123456");
  for (const fill of [[], ["red", "#ffffff"], [null, "#ffffff"], [["#ffffff", "#000000"], "#ffffff"]]) assert.equal(request(fill).ok, false, JSON.stringify(fill));
  assert.deepEqual(nodeOf(applyOverride(box(stacked), { style: { fill: ["#000000", "#ffffff"] } }), "rectangle").style.fill, ["#000000", "#ffffff"]);
});

test("上書きの中の重ねた塗りも、色の一括変更の対象にする", () => {
  const doc = documentOf(frame({ id: "f", children: [{ ...ellipse({ id: "e", style: { fill: [{ type: "palette", id: "pc" }, "#ffffff"] } }) }] }));
  const mapped = mapDocumentColors(doc, (color) => typeof color === "string" ? color : "#abcdef");
  assert.deepEqual(nodeOf(nodeOf(mapped.children[0], "frame").children[0], "ellipse").style.fill, ["#abcdef", "#ffffff"]);
});

test("プロパティで塗りを足し、並べ替え、外せる", async () => {
  const changes: Fill[] = [];
  const list = await mount(() => <FillListEditor fill={stacked} onChange={(fill) => changes.push(fill)} />);
  for (const label of ["塗り 2を上へ", "塗り 1を外す"]) await list.act(() => list.get(label).props.onClick());
  vi.unstubAllGlobals();
  assert.deepEqual(changes, [[pattern, "#00000033", gradient], [pattern, gradient]]);
  const markup = (fill: Fill) => renderToStaticMarkup(<Inspector {...inspectorHandlers} selected={box(fill)} />);
  assert.match(markup("#ffffff"), /aria-label="塗りを外す".*aria-label="塗りを追加"/);
  assert.doesNotMatch(markup(stacked), /aria-label="塗りを外す"/);
});
