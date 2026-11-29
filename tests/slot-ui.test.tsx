import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { AssetsPanel } from "../src/pages/editor/components/organisms/AssetsPanel/AssetsPanel.tsx";
import { Canvas } from "../src/pages/editor/components/organisms/Canvas/Canvas.tsx";
import type { Document } from "../src/document/types.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { LayersPanel } from "../src/pages/editor/components/organisms/LayersPanel/LayersPanel.tsx";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { component, document, frame, instance, rectangle, text } from "./support/factories.ts";
import { definitionSlots, resolveDocumentInstances } from "../src/document/instances.ts";
import { slotAreas, slotDropTarget } from "../src/pages/editor/slots.ts";

const noOp = () => {};
const card = component({ id: "cp", name: "Card", node: frame({ id: "root", name: "Card", width: 300, height: 200, slot: true, children: [
  text({ id: "title", name: "Title", x: 24, y: 24, width: 252, height: 32 }),
  frame({ id: "body", name: "Body", x: 24, y: 80, width: 252, height: 60, slot: true, children: [text({ id: "default", name: "Default" })] }),
  frame({ id: "footer", name: "Footer", x: 24, y: 150, width: 252, height: 30, slot: true }),
] }) });

function design(): Document {
  return { ...document(
    instance({ id: "use", name: "Card", componentRef: "cp", x: 100, y: 100, width: 300, height: 200, slots: { body: [rectangle({ id: "chip", name: "Chip", x: 0, y: 0, width: 40, height: 20 })] } }),
    rectangle({ id: "loose", name: "Loose", x: 500, y: 100, width: 40, height: 20 }),
  ), components: [card] };
}

test("定義の slot は、ルートを除いたフレームの印から集める", () => {
  assert.deepEqual(definitionSlots(card.node), [{ key: "body", name: "Body" }, { key: "footer", name: "Footer" }]);
});

test("レイヤーではインスタンスの下に slot の行を出し、差し替えた中身をその下に並べる。行は slot へドラッグできる", () => {
  const markup = renderToStaticMarkup(<LayersPanel nodes={design().children} selectedId={null} onSelect={noOp} onReorder={noOp}
    slotsOf={(node) => node.type === "instance" ? definitionSlots(card.node) : []} onFillSlot={noOp} />);
  const names = [...markup.matchAll(/<span class="layer-name">([^<]+)<\/span>/g)].map(([, name]) => name);
  assert.deepEqual(names, ["Loose", "Card", "Body", "Chip", "Footer"], "差し替えた中身は slot の下、差し替えていない slot には子を出さない");
  assert.match(markup, /class="layer-item slot-item"><div class="layer-row slot-row"/);
  assert.match(markup, /draggable="true"/);
});

test("アセットでコンポーネントを選ぶと定義の中のフレームを並べ、slot の印を切り換えられる", () => {
  const markup = renderToStaticMarkup(<AssetsPanel components={[card]} highlightedComponentId="cp" onPlaceInstance={noOp} onRenameComponent={noOp} onDuplicateComponent={noOp}
    onRemoveComponent={noOp} onSetComponentSlot={noOp} palette={[]} onCreatePalette={noOp} onImportPalette={noOp} onRenamePalette={noOp} onRecolorPalette={noOp}
    onDuplicatePalette={noOp} onDeletePalette={noOp} spacing={[]} spacingUsages={{}} onCreateSpacing={noOp} onRenameSpacing={noOp} onSetSpacing={noOp} onRemoveSpacing={noOp} />);
  const rows = [...markup.matchAll(/class="asset-row definition-frame-row"[^>]*>.*?<span class="asset-row-name">([^<]+)<\/span>.*?aria-pressed="(true|false)"/g)].map(([, name, pressed]) => [name, pressed]);
  assert.deepEqual(rows, [["Body", "true"], ["Footer", "true"]]);
});

test("インスタンスの「slot」の節は、差し替えているときは戻す、差し替えていないときは「既定」の札を置く", () => {
  const markup = renderToStaticMarkup(<Inspector selected={design().children[0]} componentName="Card" componentNode={card.node} components={[card]}
    onRename={noOp} onGeometry={noOp} onRotation={noOp} onOpacity={noOp} onShadows={noOp} onBlur={noOp} onMask={noOp} onTextContent={noOp}
    onTextStyle={noOp} onTextMarkRange={noOp} onShapeStyle={noOp} onFrameStyle={noOp} onFrameLayout={noOp} onSizeConstraint={noOp}
    onImageStyle={noOp} onPath={noOp} onDuplicate={noOp} onDelete={noOp} onReorder={noOp} onExportFrame={noOp} onCopyId={noOp} onOpenAnimation={noOp}
    onAddAnimation={noOp} isExporting={false} onCreateComponent={noOp} onGoToDefinition={noOp} onSetOverride={noOp} onResetOverride={noOp} onDetach={noOp} />);
  assert.match(markup, /<span class="slot-state-name">Body<\/span><button type="button" class="icon-button" aria-label="Bodyを既定の中身に戻す"/);
  assert.match(markup, /<span class="slot-state-name">Footer<\/span><span class="asset-tag">既定<\/span>/);
});

test("slot の範囲を求め、ドラッグした要素を入れる先は、点を含み、自分自身や入っている slot でないものに限る", () => {
  const current = design();
  const resolved = resolveDocumentLayout(resolveDocumentInstances(current));
  const areas = slotAreas(current, resolved);
  assert.deepEqual(areas.map(({ key, bounds }) => [key, bounds]), [["body", { x: 124, y: 180, width: 252, height: 60 }], ["footer", { x: 124, y: 250, width: 252, height: 30 }]]);
  assert.equal(slotDropTarget(current, areas, { x: 130, y: 200 }, "loose")?.key, "body");
  assert.equal(slotDropTarget(current, areas, { x: 130, y: 200 }, "chip"), undefined, "すでに入っている slot には入れない");
  assert.equal(slotDropTarget(current, areas, { x: 130, y: 200 }, "use"), undefined, "インスタンス自身の slot には入れない");
  assert.equal(slotDropTarget(current, areas, { x: 10, y: 10 }, "loose"), undefined);

  const markup = renderToStaticMarkup(<Canvas design={resolved} selectedId="use" zoom={1} drawTool="select" drawing={null} pen={null}
    slotOutlines={areas.map(({ bounds }) => bounds)} slotDropBounds={areas[1].bounds}
    onPanPointerDown={noOp} onPanPointerMove={noOp} onPanPointerUp={noOp} onWorldPointerDown={noOp} onWorldDoubleClick={noOp} onWorldPointerMove={noOp}
    onWorldPointerUp={noOp} onWorldPointerCancel={noOp} onNodePointerDown={noOp} onResizePointerDown={noOp} onNodePointerMove={noOp} onNodePointerUp={noOp} onImageError={noOp} />);
  assert.equal(markup.match(/class="slot-outline"/g)?.length, 2);
  assert.match(markup, /class="slot-outline is-drop-target" aria-hidden="true" style="left:124px;top:250px;width:252px;height:30px"/);
});
