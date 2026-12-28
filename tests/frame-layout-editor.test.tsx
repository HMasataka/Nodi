import assert from "node:assert/strict";
import { test } from "vitest";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Canvas } from "../src/pages/editor/components/organisms/Canvas/Canvas.tsx";
import { FrameLayoutEditor } from "../src/pages/editor/components/molecules/FrameLayoutEditor/FrameLayoutEditor.tsx";
import { noOperation } from "./support/handlers.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { document, frame, rectangle } from "./support/factories.ts";

test("レイアウト編集欄が現在値を表示し、解決後のキャンバスへ反映する", async () => {
  const layout = frame({ layoutMode: "vertical", padding: 16, gap: 8, alignItems: "center", justifyContent: "space-between" });
  const markup = renderToStaticMarkup(createElement(FrameLayoutEditor, { node: layout, onChange: noOperation }));
  const checked = [...markup.matchAll(/aria-checked="true"[^>]*>([^<]+)</g)].map(([, label]) => label);
  assert.deepEqual(checked, ["縦", "中央", "均等"]);
  assert.match(markup, />間隔<\/label><input[^>]*value="8"/);
  assert.match(markup, />余白<\/label><input[^>]*value="16"/);
  assert.doesNotMatch(markup, /はみ出しを隠す/);
  const none = renderToStaticMarkup(createElement(FrameLayoutEditor, { node: frame({ clipContent: true }), onChange: noOperation, onClipContent: noOperation }));
  assert.doesNotMatch(none, /間隔|揃え|配分/);
  assert.match(none, /<input type="checkbox" checked=""[^>]*\/>.*はみ出しを隠す/);

  const canvas = renderToStaticMarkup(createElement(Canvas, {
    design: resolveDocumentLayout(document(frame({
      layoutMode: "vertical", padding: 8, gap: 4, width: 100, height: 100,
      children: [rectangle({ id: "a", name: "上", width: 20, height: 10 }), rectangle({ id: "b", name: "下", width: 20, height: 10 })],
    }))),
    selectedId: null, zoom: 1, onZoom: noOperation, drawTool: "select", drawing: null,
    onNodePointerDown: noOperation, onResizePointerDown: noOperation, onNodePointerMove: noOperation, onNodePointerUp: noOperation,
    onPanPointerDown: noOperation, onPanPointerMove: noOperation, onPanPointerUp: noOperation,
    onWorldPointerDown: noOperation, onWorldPointerMove: noOperation, onWorldPointerUp: noOperation, onWorldPointerCancel: noOperation, onImageError: noOperation,
  }));
  assert.match(canvas, /left:8px;top:8px;width:20px;height:10px/);
  assert.match(canvas, /left:8px;top:22px;width:20px;height:10px/);
});
