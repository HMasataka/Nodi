import type { TextNode } from "@/document/types";
import { canvasFont, layoutTextLines, type PlacedFragment, placedFragments, placedRubies, type PlacedRuby, textFragmentStyle, type TextLine, textVerticalMetrics } from "@/rendering/textLayout";
import { layoutVerticalText, type VerticalText } from "@/rendering/verticalLayout.ts";

let measurementContext: CanvasRenderingContext2D | null = null;

function textContext(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  measurementContext ??= document.createElement("canvas").getContext("2d");
  return measurementContext;
}

/** 縦書きのテキストを、画面に描くとおりに並べた文字。 */
export function visibleVerticalText(node: TextNode): VerticalText {
  return layoutVerticalText(textContext(), node, node.height);
}

/** 画面に描く横書きの文字の位置と、書体の高さ。 */
export function visibleFragments(node: TextNode, lines: readonly TextLine[]): (PlacedFragment & { ascent: number; descent: number })[] {
  const context = textContext();
  if (!context) return [];
  return placedFragments(context, node, lines).map((fragment) => {
    const style = textFragmentStyle(node, fragment.mark);
    context.font = canvasFont(style, style.fontSize);
    return { ...fragment, ...textVerticalMetrics(context, style.fontSize) };
  });
}

/** 画面に描くルビの位置。 */
export function visibleRubies(node: TextNode, lines: readonly TextLine[]): PlacedRuby[] {
  const context = lines.some(({ fragments }) => fragments.some(({ ruby }) => ruby)) ? textContext() : null;
  return context ? placedRubies(context, node, lines) : [];
}

/** テキストを、画面に描くとおりに折り返した行。文字を測れない環境では、改行だけで分ける。 */
export function visibleTextLines(node: TextNode): TextLine[] {
  const content = node.content.replace(/\r\n?/g, "\n");
  const { maxLines } = node.style;
  const fallback = () => {
    const lines = content.split("\n");
    const shown = maxLines !== undefined && lines.length > maxLines ? [...lines.slice(0, maxLines - 1), `${lines[maxLines - 1]}…`] : lines;
    return shown.map((text) => ({ fragments: text ? [{ text, mark: null, width: 0 }] : [], width: 0 }));
  };
  const context = textContext();
  return context ? layoutTextLines(context, node).lines : fallback();
}
