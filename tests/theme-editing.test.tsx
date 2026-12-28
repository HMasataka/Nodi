import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { Canvas } from "../src/pages/editor/components/organisms/Canvas/Canvas.tsx";
import type { Document } from "../src/document/types.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { addTheme, inheritedTheme, removeTheme, setFrameTheme } from "../src/document/commands/index.ts";
import { AssetsPanel, themeColorValue } from "../src/pages/editor/components/organisms/AssetsPanel/AssetsPanel.tsx";
import { document, failure, frame, paletteColor, success } from "./support/factories.ts";
import { inspectorHandlers, noOperation } from "./support/handlers.ts";

function themed(): Document {
  return { ...document(frame({ id: "page", theme: "Dark", children: [frame({ id: "card" })] }), frame({ id: "other" })),
    themes: ["Light", "Dark"], palette: [paletteColor({ id: "ink", color: "#111111", themes: { Dark: "#eeeeee" } }), paletteColor({ id: "line", name: "線", color: "#cccccc" })] };
}

test("テーマを足すと「テーマ N」の名前で末尾に並び、最初のテーマは既定になる", () => {
  const first = success(addTheme(document()));
  assert.deepEqual([first.theme, first.document.themes], ["テーマ 1", ["テーマ 1"]]);
  const second = success(addTheme(first.document));
  assert.deepEqual(second.document.themes, ["テーマ 1", "テーマ 2"]);
  assert.equal(addTheme(second.document, "テーマ 1").type, "Failure");
});

test("テーマを外すと、指定していたフレームは親に従い、既定を外すと次のテーマの値が色そのものになる", () => {
  const withoutDark = success(removeTheme(themed(), "Dark"));
  assert.deepEqual(withoutDark.themes, ["Light"]);
  assert.equal(withoutDark.children[0].type === "frame" ? withoutDark.children[0].theme : "x", undefined);
  assert.equal(withoutDark.palette[0].themes, undefined);

  const withoutLight = success(removeTheme(themed(), "Light"));
  assert.deepEqual(withoutLight.themes, ["Dark"]);
  assert.deepEqual(withoutLight.palette.map(({ color, themes }) => [color, themes]), [["#eeeeee", undefined], ["#cccccc", undefined]]);
  assert.equal(withoutLight.children[0].type === "frame" ? withoutLight.children[0].theme : "x", "Dark", "残ったテーマの指定はそのまま");
  assert.deepEqual(success(removeTheme(withoutLight, "Dark")).themes, undefined);
  assert.match(failure(removeTheme(themed(), "Sepia")).message, /Sepia/);
});

test("指定しない要素が従うテーマは、祖先のフレームの指定か、なければ既定のテーマ", () => {
  const design = themed();
  assert.equal(inheritedTheme(design, "card"), "Dark");
  assert.equal(inheritedTheme(design, "page"), "Light");
  assert.equal(inheritedTheme(document(frame({ id: "plain" })), "plain"), undefined);
});

test("アセットにテーマの節を置き、既定に札を付け、色の行はテーマの順に見本を並べる", () => {
  const design = themed();
  assert.equal(themeColorValue(design.palette[0], "Dark", design.themes!), "#eeeeee");
  assert.equal(themeColorValue(design.palette[1], "Dark", design.themes!), "#cccccc");
  const markup = renderToStaticMarkup(<AssetsPanel components={[]} onPlaceInstance={noOperation} onRenameComponent={noOperation} onDuplicateComponent={noOperation} onRemoveComponent={noOperation}
    palette={design.palette} onCreatePalette={noOperation} onImportPalette={noOperation} onRenamePalette={noOperation} onRecolorPalette={noOperation} onDuplicatePalette={noOperation} onDeletePalette={noOperation}
    themes={design.themes} spacing={[]} spacingUsages={{}} onCreateSpacing={noOperation} onRenameSpacing={noOperation} onSetSpacing={noOperation} onRemoveSpacing={noOperation} />);
  assert.deepEqual([...markup.matchAll(/<section class="asset-section" aria-label="([^"]+)"/g)].map(([, label]) => label), ["コンポーネント", "テーマ", "色", "余白", "数値", "フォント"]);
  assert.match(markup, /<span class="asset-row-name">Light<\/span><span class="asset-tag">既定<\/span>/);
  assert.doesNotMatch(markup, /Dark<\/span><span class="asset-tag">/);
  assert.match(markup, /<span class="asset-swatches" aria-hidden="true"><span class="asset-swatch" style="background:#111111"><\/span><span class="asset-swatch" style="background:#eeeeee"><\/span><\/span>/);

  const plain = renderToStaticMarkup(<AssetsPanel components={[]} onPlaceInstance={noOperation} onRenameComponent={noOperation} onDuplicateComponent={noOperation} onRemoveComponent={noOperation}
    palette={design.palette} onCreatePalette={noOperation} onImportPalette={noOperation} onRenamePalette={noOperation} onRecolorPalette={noOperation} onDuplicatePalette={noOperation} onDeletePalette={noOperation}
    spacing={[]} spacingUsages={{}} onCreateSpacing={noOperation} onRenameSpacing={noOperation} onSetSpacing={noOperation} onRemoveSpacing={noOperation} />);
  assert.doesNotMatch(plain, /asset-swatches|theme-row/, "テーマを持たない文書では見本1つ、テーマの行なし");
  assert.match(plain, /aria-label="テーマを追加"/);
});

test("フレームのプロパティでテーマを選び、先頭の選択肢は親に従うときのテーマを添える", () => {
  const design = themed();
  const markup = (node = design.children[0], themes: readonly string[] = design.themes!) => renderToStaticMarkup(<Inspector {...inspectorHandlers} selected={node} themes={themes}
    inheritedTheme="Light" />);
  const sections = [...markup().matchAll(/aria-labelledby="inspector-([a-z]+)"/g)].map(([, id]) => id);
  assert.deepEqual(sections.slice(0, 4), ["geometry", "layout", "theme", "fill"]);
  const options = markup().match(/<select[^>]*>(.*?)<\/select>/g)!.find((select) => select.includes("親に従う"))!;
  assert.deepEqual([...options.matchAll(/<option value="([^"]*)"( selected="")?>([^<]+)<\/option>/g)].map(([, value, selected, label]) => [value, label, Boolean(selected)]),
    [["", "親に従う（Light）", false], ["Light", "Light", false], ["Dark", "Dark", true]]);
  assert.doesNotMatch(markup(design.children[0], []), /inspector-theme/, "テーマを持たない文書では節を出さない");
  assert.equal(success(setFrameTheme(design, "page", null)).children[0].type === "frame" ? (success(setFrameTheme(design, "page", null)).children[0] as { theme?: string }).theme : "x", undefined);
});

test("キャンバスでは最上位のフレームの名前を出し、テーマを指定したフレームだけ名前の右にテーマ名の札を付ける", () => {
  const markup = renderToStaticMarkup(<Canvas design={themed()} selectedId={null} zoom={1} drawTool="select" drawing={null} pen={null}
    onPanPointerDown={noOperation} onPanPointerMove={noOperation} onPanPointerUp={noOperation} onWorldPointerDown={noOperation} onWorldDoubleClick={noOperation} onWorldPointerMove={noOperation}
    onWorldPointerUp={noOperation} onWorldPointerCancel={noOperation} onNodePointerDown={noOperation} onResizePointerDown={noOperation} onNodePointerMove={noOperation} onNodePointerUp={noOperation} onImageError={noOperation} />);
  const captions = [...markup.matchAll(/<div class="canvas-frame-caption"[^>]*>(.*?)<\/div>/g)].map(([, inner]) => inner);
  assert.equal(captions.length, 2);
  assert.match(captions[0], /<span class="canvas-frame-name">画面<\/span><span class="canvas-theme-tag">Dark<\/span>/);
  assert.doesNotMatch(captions[1], /canvas-theme-tag/);
});
