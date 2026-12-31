import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { canvasInteraction } from "./support/handlers.ts";
import { CanvasNode } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { ColorResolverContext } from "../src/pages/editor/colorContext.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { removePaletteColor } from "../src/document/commands/index.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { createColorResolver, resolveColor } from "../src/document/colorRef.ts";
import { document, failure, frame, paletteColor, rectangle, success } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const ref = { type: "palette" as const, id: "pc1" };

test("resolveColor は HEX をそのまま、参照をパレットの色へ解決する", () => {
  const palette = [paletteColor({ id: "pc1", color: "#12345680" })];
  assert.equal(resolveColor("#00ff00", palette), "#00ff00");
  assert.equal(resolveColor(ref, palette), "#12345680");
  assert.equal(resolveColor({ type: "palette", id: "missing" }, palette), "#000000");
});

test("色参照は保存・再読込で参照のまま保持する", () => {
  const doc = { ...document(rectangle({ style: { fill: ref } })), palette: [paletteColor({ id: "pc1", name: "主色", color: "#123456" })] };
  const json = success(serializeDocument(doc));
  assert.match(json, /"type": "palette"/);
  assert.deepEqual(success(parseDocument(json)), doc);
});

test("存在しないパレット参照は保存・読み込みで拒否する", () => {
  const broken = { ...document(rectangle({ style: { fill: { type: "palette", id: "missing" } } })), palette: [paletteColor({ id: "pc1", color: "#123456" })] };
  assert.equal(serializeDocument(broken).type, "Failure");
  const wire = { version: 1, children: [{ id: "r", name: "矩形", type: "rectangle", x: 0, y: 0, width: 10, height: 10,
    style: { fill: { type: "palette", id: "missing" } } }], palette: [{ id: "pc1", name: "主色", color: "#123456" }] };
  assert.equal(parseDocument(JSON.stringify(wire)).type, "Failure");
});

test("使われていないパレット色は、削除すると文書から消える", () => {
  const doc = { ...document(rectangle()), palette: [paletteColor({ id: "pc1" })] };
  assert.deepEqual(success(removePaletteColor(doc, "pc1")).palette, []);
  assert.match(failure(removePaletteColor(doc, "missing")).message, /パレットの色が見つかりません: missing/);
});

test("編集画面と PNG は同じ解決色を使う", async () => {
  const palette = [paletteColor({ id: "pc1", color: "#123456" })];
  const box = rectangle({ id: "box", style: { fill: ref } });
  const root = frame({ id: "root", width: 100, height: 50, style: { fill: null }, children: [box] });
  const markup = renderToStaticMarkup(
    <ColorResolverContext.Provider value={createColorResolver(palette)}>
      <CanvasNode node={root} selectedId={null}
        interaction={canvasInteraction} />
    </ColorResolverContext.Provider>,
  );
  assert.match(markup, /fill="#123456"/);

  const { context, environment } = fakeCanvas({ measureText: () => ({ width: 0 }) });
  success(await renderSingleFramePng(root, environment, { palette }));
  assert.equal(context.fillStyle, "#123456");
});
