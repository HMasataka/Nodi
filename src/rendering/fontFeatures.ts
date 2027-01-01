import type { TextNode } from "@/document/types.ts";

/** `font-feature-settings` に渡す値。何も指定しなければ undefined。文字詰めは横書きの字形なので、縦書きでは使わない。 */
export function fontFeatureSettings({ style }: TextNode): string | undefined {
  const features = style.fontFeatures?.filter((feature) => feature !== "palt" || style.writingMode === "horizontal");
  return features?.length ? features.map((feature) => `"${feature}"`).join(", ") : undefined;
}

/** 機能を効かせている途中の Canvas。中で呼ぶ計測は、そのまま動かす。 */
const active = new WeakSet<CanvasRenderingContext2D>();

/** `font` を必ず解決し直させる。同じ値を入れ直しても、WebKit は前の字形の機能のまま幅を返す。 */
function resetFont(ctx: CanvasRenderingContext2D) {
  ctx.font = "1px serif";
}

/**
 * Canvas を見えない形で文書に置いて `run` を動かす。`run` は使う `font` を自分で設定する。
 * 字形の機能も文字の縁の描き方も Canvas に指定する API がなく、文書の中にある canvas 要素の CSS に従う。
 */
function insideDocument<T>(ctx: CanvasRenderingContext2D, settings: string | undefined, run: () => T): T {
  const { canvas } = ctx;
  if (!canvas?.style || active.has(ctx)) return run();
  const { cssText } = canvas.style;
  const placed = canvas.isConnected;
  canvas.style.display = "none";
  if (settings) canvas.style.fontFeatureSettings = settings;
  if (!placed) document.body.append(canvas);
  resetFont(ctx);
  active.add(ctx);
  try {
    return run();
  } finally {
    active.delete(ctx);
    canvas.style.cssText = cssText;
    if (!placed) canvas.remove();
    resetFont(ctx);
  }
}

/** テキストの字形の機能を効かせて、文字を測る。 */
export function withFontFeatures<T>(ctx: CanvasRenderingContext2D, node: TextNode, run: () => T): T {
  const settings = fontFeatureSettings(node);
  return settings ? insideDocument(ctx, settings, run) : run();
}

/** 編集画面と同じ字形の機能と文字の縁で、文字を描く。文書の外の Canvas は文字の縁を太く描く。 */
export function withEditorText<T>(ctx: CanvasRenderingContext2D, node: TextNode, run: () => T): T {
  return insideDocument(ctx, fontFeatureSettings(node), run);
}
