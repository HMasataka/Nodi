import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { rectangle } from "./support/factories.ts";

import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { formatPercent, parsePercent } from "../src/pages/editor/percent.ts";

const noOp = () => {};
const handlers = { onRename: noOp, onGeometry: noOp, onRotation: noOp, onOpacity: noOp, onShadows: noOp, onBlur: noOp, onMask: noOp,
  onTextContent: noOp, onTextStyle: noOp, onTextMarkRange: noOp, onShapeStyle: noOp, onFrameStyle: noOp, onFrameLayout: noOp,
  onSizeConstraint: noOp, onImageStyle: noOp, onPath: noOp, onDuplicate: noOp, onDelete: noOp, onReorder: noOp, onExportFrame: noOp,
  onCopyId: noOp, onOpenAnimation: noOp, onAddAnimation: noOp, isExporting: false, onCreateComponent: noOp, onGoToDefinition: noOp, onSetOverride: noOp, onDetach: noOp };

test("不透明度の欄は 0.01 刻みのどの値でも端数を出さない", () => {
  for (let percent = 0; percent <= 100; percent += 1) {
    const markup = renderToStaticMarkup(<Inspector {...handlers} selected={rectangle({ opacity: percent / 100 })} />);
    assert.equal(markup.match(/>不透明度<\/label><input[^>]*value="([^"]*)"/)?.[1], String(percent));
  }
});

test("欄に出した百分率を読み取ると、元の割合に戻る", () => {
  for (let step = 0; step <= 10_000; step += 1) {
    const ratio = Number((step / 10_000).toFixed(4));
    assert.equal(parsePercent(formatPercent(ratio)), ratio);
  }
  assert.ok(Number.isNaN(parsePercent(" ")));
  assert.ok(Number.isNaN(parsePercent("abc")));
});
