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
 * テキストの字形の機能を効かせた Canvas で `run` を動かす。`run` は使う `font` を自分で設定する。
 * Canvas には機能を指定する API がなく、文書の中にある canvas 要素の CSS に従うので、動かす間だけ見えない形で文書に置く。
 */
export function withFontFeatures<T>(ctx: CanvasRenderingContext2D, node: TextNode, run: () => T): T {
  const settings = fontFeatureSettings(node);
  const { canvas } = ctx;
  if (!settings || !canvas?.style || active.has(ctx)) return run();
  const { cssText } = canvas.style;
  const placed = canvas.isConnected;
  canvas.style.display = "none";
  canvas.style.fontFeatureSettings = settings;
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
