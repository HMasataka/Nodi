import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import type { ConicFill } from "../src/document/types.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { ellipseShape } from "../src/document/shapePath.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { FillEditor } from "../src/pages/editor/components/molecules/FillEditor";
import { mapDocumentColors } from "../src/document/colorRef.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { ShapeSvg } from "../src/pages/editor/components/molecules/CanvasNode/ShapeSvg.tsx";
import { switchFillKind } from "../src/pages/editor/components/molecules/FillEditor/FillEditor.tsx";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document as documentOf, ellipse, frame, nodeOf, resolveHex, success, text } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const conic: ConicFill = { type: "conic", center: { x: 0.25, y: 0.5 }, angle: 90, stops: [{ position: 0, color: "#ff0000" }, { position: 0.5, color: "#00ff00" }, { position: 1, color: "#ff0000" }] };
const dial = ellipse({ id: "dial", width: 40, height: 20, style: { fill: conic, stroke: null } });

test("編集画面と PNG で、同じ中心と、上を0度とする同じ向きから描く", async () => {
  const markup = renderToStaticMarkup(<ShapeSvg shape={ellipseShape(40, 20, dial.style, resolveHex)} gradientId="g" width={40} height={20} />);
  // 枠の3倍の広さに描くので、中心は幅と高さの1つ分だけずれる。
  assert.match(markup, /<clipPath id="g">.*<foreignObject x="-40" y="-20" width="120" height="60">.*conic-gradient\(from 90deg at 50px 30px, #ff0000 0%, #00ff00 50%, #ff0000 100%\)/);
  const created: number[][] = [];
  const stops: unknown[] = [];
  const { environment } = fakeCanvas({ createConicGradient: (...values: number[]) => { created.push(values); return { addColorStop: (...stop: unknown[]) => { stops.push(stop); } }; } });
  success(await renderSingleFramePng(frame({ width: 40, height: 20, style: { fill: null, stroke: null }, children: [dial] }), environment));
  assert.deepEqual(created, [[0, 10, 10]]);
  assert.deepEqual(stops, [[0, "#ff0000"], [0.5, "#00ff00"], [1, "#ff0000"]]);
});

test("MCP・Undo・保存と再読込で保たれ、不正な値とテキストの色では拒否する", () => {
  const editor = agentEditor(documentOf(ellipse({ id: "dial" }), text({ id: "label" })));
  const request = (fill: unknown) => dispatchAgentRequest(editor.api, "set_shape_style", { id: "dial", fill });
  assert.deepEqual((responseData(request(conic)).style as { fill: unknown }).fill, conic);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  const mapped = nodeOf(mapDocumentColors(editor.document, () => "#000000").children[0], "ellipse").style.fill as ConicFill;
  assert.deepEqual(mapped.stops.map(({ color }) => color), ["#000000", "#000000", "#000000"]);
  assert.deepEqual(undo(editor.history).present.children[0], ellipse({ id: "dial" }));
  for (const invalid of [{ ...conic, angle: undefined }, { ...conic, center: { x: 2, y: 0 } }, { ...conic, radius: 1 }]) assert.equal(request(invalid).ok, false);
  assert.equal(dispatchAgentRequest(editor.api, "set_text_style", { id: "label", color: conic }).ok, false);
});

test("塗りの種類で円錐を選べ、色を引き継ぐ。種類を絞った欄には出さない", () => {
  assert.deepEqual(switchFillKind({ ...conic, type: "linear", start: { x: 0, y: 0 }, end: { x: 1, y: 0 } } as never, "conic"), { type: "conic", center: { x: 0.5, y: 0.5 }, angle: 0, stops: conic.stops });
  const editor = (kinds?: ["solid"]) => renderToStaticMarkup(<FillEditor fill={conic} kinds={kinds} onChange={() => {}} />);
  assert.match(editor(), /円錐/);
  assert.match(editor(), /aria-label="角度"|>角度</);
  assert.doesNotMatch(editor(["solid"]), /円錐/);
});
