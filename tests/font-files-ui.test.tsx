import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import type { EmbeddedFont } from "../src/document/types.ts";
import { noOperation } from "./support/handlers.ts";
import { AssetsPanel, fontFamiliesOf, fontFileLabel, fontFileMenuEntries, fontFileSize, fontFilesOf } from "../src/pages/editor/components/organisms/AssetsPanel/AssetsPanel.tsx";

const font = (id: string, family: string, weight: [number, number], style: "normal" | "italic" = "normal", base64Length = 1368): EmbeddedFont =>
  ({ id, family, style, weight, source: `data:font/ttf;base64,${"A".repeat(base64Length)}` });

test("ファイルの行の名前は太さの名前と値、斜体なら Italic、可変フォントは範囲にする。大きさは KB・MB で出す", () => {
  assert.equal(fontFileLabel(font("a", "Inter", [400, 400])), "Regular 400");
  assert.equal(fontFileLabel(font("a", "Inter", [700, 700], "italic")), "Bold Italic 700");
  assert.equal(fontFileLabel(font("a", "Inter", [100, 900])), "100–900");
  assert.equal(fontFileSize(font("a", "Inter", [400, 400], "normal", 1368).source), "1 KB");
  assert.equal(fontFileSize(`data:font/ttf;base64,${"A".repeat(4 * 1024 * 1024 / 3 * 2)}`), "2.0 MB");
  assert.deepEqual(fontFilesOf([new File([""], "a.ttf"), new File([""], "b.OTF"), new File([""], "c.woff")]).map(({ name }) => name), ["a.ttf", "b.OTF"]);
});

test("フォントファイルはファミリごとにまとめ、ファミリの最後のファイルを使っているテキストがあるときは外せない", () => {
  const fonts = [font("a", "Inter", [400, 400]), font("b", "Noto", [100, 900]), font("c", "Inter", [700, 700])];
  assert.deepEqual(fontFamiliesOf(fonts).map(({ family, files }) => [family, files.map(({ id }) => id)]), [["Inter", ["a", "c"]], ["Noto", ["b"]]]);
  const [blocked] = fontFileMenuEntries(3, { remove: noOperation });
  assert.ok(blocked.type === "item" && blocked.disabled && blocked.detail === "3 箇所で使用");
  const [free] = fontFileMenuEntries(0, { remove: noOperation });
  assert.ok(free.type === "item" && !free.disabled && free.detail === undefined);
});

test("アセットにフォントファイルの節を置き、ファミリの行と字下げしたファイルの行、読み込めなかったファイルの札を出す", () => {
  const fonts = [font("a", "Inter", [400, 400]), font("b", "Display", [400, 400])];
  const markup = renderToStaticMarkup(<AssetsPanel components={[]} onPlaceInstance={noOperation} onRenameComponent={noOperation} onDuplicateComponent={noOperation} onRemoveComponent={noOperation}
    palette={[]} onCreatePalette={noOperation} onImportPalette={noOperation} onRenamePalette={noOperation} onRecolorPalette={noOperation} onDuplicatePalette={noOperation} onDeletePalette={noOperation}
    spacing={[]} spacingUsages={{}} onCreateSpacing={noOperation} onRenameSpacing={noOperation} onSetSpacing={noOperation} onRemoveSpacing={noOperation}
    fonts={fonts} failedFontIds={["b"]} fontUsage={() => 0} onImportFonts={noOperation} onRemoveFont={noOperation} />);
  assert.deepEqual([...markup.matchAll(/<section class="asset-section" aria-label="([^"]+)"/g)].map(([, label]) => label).slice(-1), ["フォントファイル"]);
  assert.match(markup, /aria-label="フォントファイルを取り込む"/);
  assert.match(markup, /<input class="image-file-input" type="file" accept=".ttf,.otf,font\/ttf,font\/otf" multiple=""/);
  assert.match(markup, /class="asset-row font-family-row"><span class="asset-row-name font-family-name" style="font-family:&quot;Nodi Embedded Inter&quot;, sans-serif">Inter<\/span><span class="asset-row-value">1<\/span>/);
  assert.match(markup, /class="asset-row font-file-row"><button[^>]*>Regular 400<\/button><span class="asset-row-value">1 KB<\/span>/);
  assert.match(markup, /class="asset-row font-file-row is-failed"><svg[^]*?>Regular 400<\/button><span class="asset-tag">読み込み失敗<\/span>/);
});
