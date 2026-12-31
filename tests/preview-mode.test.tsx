import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import { useState } from "react";

import type { DocumentNode } from "../src/document/types.ts";
import { usePreviewMode } from "../src/pages/editor/hooks/usePreviewMode.ts";

import { readNumber } from "../src/pages/editor/numberInput.ts";
import { document, frame, rectangle } from "./support/factories.ts";
import { PreviewStage, resolvePreviewFrame } from "../src/pages/editor/components/organisms/PreviewStage/PreviewStage.tsx";

test("選択中のフレームを左上の原点に置き直し、指定の幅で自動レイアウトを解いて描く", () => {
  const card = frame({ id: "card", name: "Card", x: 300, y: 80, width: 300, height: 200, layoutMode: "vertical", padding: 10,
    children: [rectangle({ id: "fill", width: 50, height: 20, widthConstraint: { mode: "fill" } })] });
  const resolved = resolvePreviewFrame(document(card), card, 390);
  assert.deepEqual([resolved.x, resolved.y, resolved.width], [0, 0, 390]);
  assert.equal(resolved.children[0].width, 370);
  const markup = renderToStaticMarkup(<PreviewStage design={document(card)} frame={card} onClose={() => {}} />);
  assert.match(markup, /<section class="preview-mode" aria-label="プレビュー">/);
  assert.match(markup, /class="canvas-chip preview-bar">.*<button type="button" class="icon-button" aria-label="プレビューを閉じる"/);
  assert.match(markup, /class="preview-caption">Card · 300 px</);
  assert.doesNotMatch(markup, /resize-handle|is-selected/);
});

test("フレームから選択が外れたらプレビューを終え、もう一度フレームを選んでも開く操作をするまで開かない", () => {
  const card = frame({ id: "card" });
  const wide = frame({ id: "wide" });
  type Preview = ReturnType<typeof usePreviewMode>;
  // 描画のたびに1つずつ操作を進め、操作の後に対象になっているフレームを記録する。
  function targets(steps: ((preview: Preview, select: (node: DocumentNode | undefined) => void) => void)[]): (string | null)[] {
    const shown: (string | null)[] = [];
    function Harness() {
      const [step, setStep] = useState(0);
      const [selected, setSelected] = useState<DocumentNode | undefined>(card);
      const preview = usePreviewMode(selected);
      if (step > 0) shown[step - 1] = preview.frame?.id ?? null;
      if (step < steps.length) { steps[step](preview, setSelected); setStep(step + 1); }
      return null;
    }
    renderToStaticMarkup(<Harness />);
    return shown;
  }
  assert.deepEqual(targets([
    (preview) => preview.toggle(),
    (_, select) => select(wide),
    (_, select) => select(rectangle()),
    (_, select) => select(card),
    (preview) => preview.toggle(),
    (_, select) => select(undefined),
    (preview) => assert.equal(preview.toggle(), false),
    (_, select) => select(card),
    (preview) => preview.toggle(),
    (preview) => preview.toggle(),
  ]), ["card", "wide", null, null, "card", null, null, null, "card", null]);
});

test("上中央に 320・390・768・1024・1440 の切り換えと幅の入力欄を置き、今の幅を選ぶ", () => {
  assert.equal(readNumber("390", { above: 0 }), 390);
  assert.equal(readNumber("0", { above: 0 }), null);
  assert.equal(readNumber("", { above: 0 }), null);
  const markup = renderToStaticMarkup(<PreviewStage design={document()} frame={frame({ name: "Card", width: 390 })} onClose={() => {}} />);
  assert.deepEqual([...markup.matchAll(/role="radio"[^>]*aria-checked="(true|false)"[^>]*>(\d+)</g)].map(([, checked, label]) => `${label}:${checked}`),
    ["320:false", "390:true", "768:false", "1024:false", "1440:false"]);
  assert.match(markup, />幅<\/label><input[^>]*value="390"/);
  const custom = renderToStaticMarkup(<PreviewStage design={document()} frame={frame({ width: 500 })} onClose={() => {}} />);
  assert.doesNotMatch(custom, /aria-checked="true"/);
  assert.match(custom, /tabindex="0">320</);
});
