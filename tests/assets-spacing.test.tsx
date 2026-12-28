import assert from "node:assert/strict";
import { test } from "vitest";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { noOperation } from "./support/handlers.ts";
import { readNumber } from "../src/pages/editor/numberInput.ts";
import { rowMenuEntries } from "../src/pages/editor/components/molecules/AssetRow/AssetRow.tsx";
import { AssetsPanel, type AssetsPanelProps, nextSpacingName } from "../src/pages/editor/components/organisms/AssetsPanel/AssetsPanel.tsx";

const props: AssetsPanelProps = {
  components: [], onPlaceInstance: noOperation, onRenameComponent: noOperation, onDuplicateComponent: noOperation, onRemoveComponent: noOperation,
  palette: [], onCreatePalette: noOperation, onImportPalette: noOperation, onRenamePalette: noOperation, onRecolorPalette: noOperation, onDuplicatePalette: noOperation, onDeletePalette: noOperation,
  spacing: [{ id: "inset", name: "Card / Inset", value: 24 }, { id: "gap", name: "Card / Gap", value: 16 }],
  spacingUsages: { inset: 3 }, onCreateSpacing: noOperation, onRenameSpacing: noOperation, onSetSpacing: noOperation, onRemoveSpacing: noOperation,
};

test("見出しに名前・件数・追加を置き、行に名前と px 値を並べる", () => {
  const markup = renderToStaticMarkup(createElement(AssetsPanel, props));
  const section = markup.slice(markup.indexOf('aria-label="余白"'));
  assert.match(section, /<h2 class="asset-header-title">余白<span class="asset-header-count">2<\/span><\/h2><div class="asset-header-actions"><button[^>]*aria-label="余白を追加"/);
  assert.match(section, /aria-pressed="false">Card \/ Inset<\/button><span class="asset-row-value">24<\/span>/);
  assert.match(section, /aria-pressed="false">Card \/ Gap<\/button><span class="asset-row-value">16<\/span>/);
});

test("追加する余白の名前は使われていない番号を選ぶ", () => {
  assert.equal(nextSpacingName([]), "余白 1");
  assert.equal(nextSpacingName([{ id: "a", name: "余白 1", value: 8 }, { id: "b", name: "余白 3", value: 8 }]), "余白 2");
});

test("px 値は 0 以上の数だけを受け付ける", () => {
  assert.equal(readNumber("12", { min: 0 }), 12);
  assert.equal(readNumber(" 4.5 ", { min: 0 }), 4.5);
  assert.equal(readNumber("0", { min: 0 }), 0);
  assert.equal(readNumber("-1", { min: 0 }), null);
  assert.equal(readNumber("", { min: 0 }), null);
  assert.equal(readNumber("abc", { min: 0 }), null);
});

test("「⋯」メニューに名前を変更・削除を並べ、それぞれの操作を呼ぶ", () => {
  const calls: string[] = [];
  const entries = rowMenuEntries({ rename: () => calls.push("rename"), remove: () => calls.push("remove") });
  assert.deepEqual(entries.map((entry) => entry.type === "item" ? entry.label : entry.type), ["名前を変更", "separator", "削除"]);
  for (const entry of entries) if (entry.type === "item") entry.onSelect();
  assert.deepEqual(calls, ["rename", "remove"]);
});
