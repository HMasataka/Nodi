import type { LayoutMeasure } from "@/document/layout.ts";
import { layoutVerticalText } from "@/rendering/verticalLayout.ts";
import { resolvedTextFont } from "@/document/textFonts.ts";
import { withFontFeatures } from "@/rendering/fontFeatures.ts";
import { gapWidth, isJustified, justifiedGaps } from "@/rendering/justify.ts";
import { graphemeSegments, limitLines, TEXT_PADDING, type TextUnit, verticalAlignOffset, wrapTextUnits } from "@/document/textLayout.ts";
import type { TextMark, TextNode } from "@/document/types.ts";

/** 同じ書式で続けて描く文字。`spacing` は、両端をそろえるために1文字ごとに足す字間。 */
export interface TextFragment { text: string; mark: TextMark | null; width: number; spacing?: number }
export interface TextLine { fragments: TextFragment[]; width: number }

/** コードの装飾の背景の角丸。 */
export const CODE_CORNER_RADIUS = 3;

/** Canvas の `font` に渡す書式。 */
export function canvasFont({ fontWeight, fontFamily }: { fontWeight: number; fontFamily: string }, fontSize: number): string {
  return `${fontWeight} ${fontSize}px ${fontFamily}`;
}

/** 今の `font` で描く文字の、基準線から上と下の高さ。測れない環境では文字サイズから見積もる。 */
export function textVerticalMetrics(ctx: CanvasRenderingContext2D, fontSize: number): { ascent: number; descent: number } {
  const metrics = ctx.measureText("Mg");
  return { ascent: metrics.fontBoundingBoxAscent ?? fontSize, descent: metrics.fontBoundingBoxDescent ?? fontSize * 0.35 };
}

/** 取り消し線の太さ。WebKit が編集画面に描く線と同じ。 */
export function strikethroughWidth(fontSize: number): number {
  return Math.max(1, fontSize / 16);
}

/** 文字に付いている装飾。 */
export function markOf(node: TextNode, unit: TextUnit): TextMark | null {
  return node.marks?.find((mark) => mark.start <= unit.start && mark.end >= unit.end) ?? null;
}

export function textFragmentStyle(node: TextNode, mark: TextMark | null) {
  const font = resolvedTextFont({ fontFamily: mark?.fontFamily ?? (mark?.code ? "monospace" : node.style.fontFamily),
    fontWeight: mark?.fontWeight ?? node.style.fontWeight });
  return { ...font, fontSize: mark?.fontSize ?? node.style.fontSize, color: mark?.color ?? node.style.color, underline: mark?.underline === true, strikethrough: mark?.strikethrough === true, code: mark?.code === true };
}

/** 文字サイズか書体を変えた文字がある行か。 */
export function hasMixedFont({ fragments }: Pick<TextLine, "fragments">): boolean {
  return fragments.some(({ mark }) => mark?.fontSize !== undefined || mark?.fontFamily !== undefined);
}

/**
 * 行の高さとベースラインを決める書体。その行で一番大きい文字に合わせる。
 * 本文のサイズが一番大きければ本文の書体を使い、サイズを変えていない行の位置を動かさない。
 */
export function textLineFont(node: TextNode, { fragments }: Pick<TextLine, "fragments">) {
  const base = textFragmentStyle(node, null);
  if (fragments.length === 0) return base;
  const styles = fragments.map(({ mark }) => textFragmentStyle(node, mark));
  const largest = styles.reduce((found, style) => style.fontSize > found.fontSize ? style : found);
  return largest.fontSize === base.fontSize ? base : largest;
}

export function textLineHeight(node: TextNode, line: Pick<TextLine, "fragments">): number {
  return textLineFont(node, line).fontSize * node.style.lineHeight;
}

/** 枠の上端から最初の行の上端までの距離。 */
export function textLinesTop(node: TextNode, lines: readonly Pick<TextLine, "fragments">[]): number {
  const height = lines.reduce((sum, line) => sum + textLineHeight(node, line), 0);
  return TEXT_PADDING + verticalAlignOffset(node.style.verticalAlign, node.height - TEXT_PADDING * 2 - height);
}

export function layoutTextLines(ctx: CanvasRenderingContext2D, node: TextNode, wrapWidth = node.width) {
  return withFontFeatures(ctx, node, () => layoutLines(ctx, node, wrapWidth));
}

function layoutLines(ctx: CanvasRenderingContext2D, node: TextNode, wrapWidth: number) {
  const baseFont = canvasFont(resolvedTextFont(node.style), node.style.fontSize);
  ctx.font = baseFont;
  const letterSpacing = node.style.letterSpacing;
  const nativeSpacing = "letterSpacing" in ctx;
  if (nativeSpacing) ctx.letterSpacing = `${letterSpacing}px`;
  function fragments(units: TextUnit[], gaps: boolean[] = []): (TextFragment & { spaced: boolean })[] {
    const groups: Array<{ text: string; mark: TextMark | null; spaced: boolean }> = [];
    for (const [index, unit] of units.entries()) {
      const mark = markOf(node, unit);
      const spaced = gaps[index] ?? false;
      const last = groups[groups.length - 1];
      if (last?.mark === mark && last.spaced === spaced) last.text += unit.text;
      else groups.push({ text: unit.text, mark, spaced });
    }
    return groups.map(({ text, mark, spaced }) => {
      const style = textFragmentStyle(node, mark);
      ctx.font = canvasFont(style, style.fontSize);
      return { text, mark, spaced, width: ctx.measureText(text).width + (nativeSpacing ? 0 : graphemeSegments(text).length * letterSpacing) };
    });
  }
  const available = wrapWidth - TEXT_PADDING * 2;
  const widthOf = (parts: TextFragment[]) => parts.reduce((width, fragment) => width + fragment.width, 0);
  const measure = (units: TextUnit[]) => widthOf(fragments(units));
  const lines: TextLine[] = limitLines(wrapTextUnits(node.content, available, measure), node.style.maxLines, (units) => measure(units) <= available)
    .map((units, index, all) => {
      const gaps = isJustified(node, units, all[index + 1]) ? justifiedGaps(units.map((unit) => unit.text)) : [];
      const natural = fragments(units, gaps);
      const gap = gapWidth(available - widthOf(natural), gaps.filter(Boolean).length);
      const parts = natural.map(({ spaced, ...fragment }): TextFragment => spaced && gap > 0
        ? { ...fragment, spacing: gap, width: fragment.width + gap * graphemeSegments(fragment.text).length } : fragment);
      return { fragments: parts, width: widthOf(parts) };
    });
  ctx.font = baseFont;
  return { lines, nativeSpacing, letterSpacing };
}

/** 行の上端からベースラインまでの距離。編集画面の行ボックスと同じく、行の高さの余りを上下に等しく分ける。 */
export function textLineBaseline(ctx: CanvasRenderingContext2D, node: TextNode, line: Pick<TextLine, "fragments">): number {
  const font = textLineFont(node, line);
  ctx.font = canvasFont(font, font.fontSize);
  const { ascent, descent } = textVerticalMetrics(ctx, font.fontSize);
  return (textLineHeight(node, line) - ascent - descent) / 2 + ascent;
}

/**
 * テキストの内容とフォントから必要な幅・高さを測る。`wrapWidth` を渡すとその幅で
 * 折り返したときの高さを返す（省略時は折り返さず明示改行だけを数える）。`baseline` は枠の上端から最初の行のベースラインまで。
 * 縦書きは要素の高さで折り返すので、`wrapWidth` は使わない。横向きのベースラインもない。
 */
export function measureTextSize(ctx: CanvasRenderingContext2D, node: TextNode, wrapWidth = Number.POSITIVE_INFINITY): { width: number; height: number; baseline?: number } {
  if (node.style.writingMode === "vertical") {
    const { width, height } = layoutVerticalText(ctx, node);
    return { width, height };
  }
  const { lines } = layoutTextLines(ctx, node, wrapWidth);
  const width = lines.reduce((max, line) => Math.max(max, line.width), 0) + TEXT_PADDING * 2;
  const height = lines.reduce((sum, line) => sum + textLineHeight(node, line), 0) + TEXT_PADDING * 2;
  return { width, height, baseline: textLinesTop(node, lines) + textLineBaseline(ctx, node, lines[0]) };
}

/** テキストだけを内容サイズで測り、それ以外は格納サイズを返す座標解決用の measure。 */
export function createLayoutMeasure(ctx: CanvasRenderingContext2D): LayoutMeasure {
  return (node, wrapWidth) => node.type === "text" ? measureTextSize(ctx, node, wrapWidth) : { width: node.width, height: node.height };
}
