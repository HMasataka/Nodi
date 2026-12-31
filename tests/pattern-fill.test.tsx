import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import type { PatternFill } from "../src/document/types.ts";
import { patternLines } from "../src/document/shapePath.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { switchFillKind } from "../src/pages/editor/components/molecules/FillEditor/FillEditor.tsx";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document, frame, paletteColor, rectangle, success } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const pattern: PatternFill = { type: "pattern", pattern: "lines", spacing: 10, size: 2, angle: 0, color: "#112233", background: "#ffeedd" };
/** 模様の線の始点の y。横線なら、線の並ぶ位置になる。 */
const rows = (fill: PatternFill, width: number, height: number) => patternLines(fill, width, height).flatMap((command) => command.kind === "move" ? [Math.round(command.y * 1000) / 1000] : []);

test("間隔を保ったまま、要素の大きさに合わせて数が増減する。点は升目の中央に並ぶ", () => {
  assert.deepEqual(rows(pattern, 50, 20), [0, 10, 20]);
  assert.deepEqual(rows(pattern, 50, 40), [0, 10, 20, 30, 40]);
  assert.deepEqual(rows({ ...pattern, pattern: "dots" }, 50, 20), [-5, 5, 15, 25].filter((y) => y > -3 && y < 23));
  assert.equal(rows({ ...pattern, pattern: "grid" }, 50, 20).length, 3 + 6);
});

test("どの角度でも、線は要素の四隅を覆う", () => {
  for (const angle of [0, 30, 45, 90, 135, 200, -60]) {
    const lines = patternLines({ ...pattern, angle }, 80, 30).flatMap((command) => command.kind === "move" || command.kind === "line" ? [command] : []);
    for (const corner of [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 0, y: 30 }, { x: 80, y: 30 }]) {
      const covered = lines.some((start, index) => {
        const end = lines[index + 1];
        if (start.kind !== "move" || !end) return false;
        const length = Math.hypot(end.x - start.x, end.y - start.y);
        const along = ((corner.x - start.x) * (end.x - start.x) + (corner.y - start.y) * (end.y - start.y)) / length;
        const away = Math.abs((corner.x - start.x) * (end.y - start.y) - (corner.y - start.y) * (end.x - start.x)) / length;
        return along >= -1e-9 && along <= length + 1e-9 && away <= pattern.spacing;
      });
      assert.ok(covered, `${angle} 度の (${corner.x}, ${corner.y})`);
    }
  }
});

test("編集画面と PNG は同じ線を、下地に重ねて要素の形で切り抜く", async () => {
  const node = frame({ width: 40, height: 20, style: { fill: { ...pattern, pattern: "dots" }, stroke: null } });
  const markup = renderToStaticMarkup(<CanvasNode node={node} selectedId={null} interaction={canvasInteraction} />);
  assert.match(markup, /fill="#ffeedd"/);
  assert.match(markup, /<clipPath id="([^"]+)">.*clip-path="url\(#\1\)" fill="none" stroke="#112233" stroke-width="2" stroke-linecap="round" stroke-dasharray="0 10"/);
  const calls: unknown[] = [];
  const { environment } = fakeCanvas({
    fill() { calls.push(["fill", this.fillStyle]); }, clip() { calls.push(["clip"]); },
    setLineDash(dash: number[]) { calls.push(["dash", dash]); }, stroke() { calls.push(["stroke", this.strokeStyle, this.lineWidth, this.lineCap]); },
  });
  success(await renderSingleFramePng(node, environment));
  assert.deepEqual(calls.slice(calls.findIndex((call) => (call as unknown[])[1] === "#ffeedd")).slice(0, 4), [["fill", "#ffeedd"], ["clip"], ["dash", [0, 10]], ["stroke", "#112233", 2, "round"]]);
});

test("種類を切り換えると色を引き継ぐ", () => {
  assert.deepEqual(switchFillKind("#123456", "pattern"), { type: "pattern", pattern: "lines", spacing: 16, size: 1, angle: 0, color: "#123456", background: null });
  assert.equal(switchFillKind(pattern, "solid"), "#112233");
  const linear = switchFillKind(pattern, "linear");
  assert.equal(typeof linear === "object" && linear.type === "linear" && linear.stops[0].color, "#112233");
});

test("MCP から設定でき、Undo と保存・再読込で保たれる。パレットの色も使え、正しくない値は断る", () => {
  const original = { ...document(rectangle({ id: "tile" })), palette: [paletteColor({ id: "ink", name: "墨", color: "#222222" })] };
  const editor = agentEditor(original);
  const request = (fill: object) => dispatchAgentRequest(editor.api, "set_shape_style", { id: "tile", fill });
  const fill = { ...pattern, color: { type: "palette" as const, id: "ink" }, background: null };
  responseData(request(fill));
  const [tile] = editor.document.children;
  assert.deepEqual(tile.type === "rectangle" && tile.style.fill, fill);
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.deepEqual(undo(editor.history).present, original);
  const missing = { type: "palette" as const, id: "gone" };
  for (const broken of [{ ...pattern, color: missing }, { ...pattern, background: missing }]) {
    assert.equal(parseDocument(JSON.stringify(document(rectangle({ style: { fill: broken } })))).type, "Failure");
  }
  for (const invalid of [{ ...pattern, spacing: 0.5 }, { ...pattern, size: 0 }, { ...pattern, pattern: "stars" }, { ...pattern, color: "red" }, { ...pattern, background: undefined }]) {
    assert.equal(request(invalid).ok, false);
  }
});
