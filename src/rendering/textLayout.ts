import type { LayoutMeasure } from "@/document/layout.ts";
import { layoutVerticalText } from "@/rendering/verticalLayout.ts";
import { resolvedTextFont } from "@/document/textFonts.ts";
import { withFontFeatures } from "@/rendering/fontFeatures.ts";
import type { BorderEdge, TextMark, TextNode } from "@/document/types.ts";
import { EM_ASCENT, fitRuby, isInsideRuby, rubyFontSize, rubyFor } from "@/rendering/ruby.ts";
import { gapWidth, isJustified, justifiedGaps, lineAlign } from "@/rendering/justify.ts";
import { graphemeSegments, limitLines, TEXT_PADDING, type TextUnit, verticalAlignOffset, wrapTextUnits } from "@/document/textLayout.ts";

/** 親文字の上に置くルビ。`start` は、文字の並びの左端から書き始めまでの距離。 */
export interface FragmentRuby { text: string; fontSize: number; spacing: number; start: number }
/**
 * 同じ書式で続けて描く文字。`spacing` は、両端をそろえるためか、長いルビを収めるために1文字ごとに足す字間。
 * `shift` は文字を右へずらす量、`after` は後ろに空ける幅で、どちらもルビの付いた文字だけが持つ。
 */
export interface TextFragment { text: string; mark: TextMark | null; width: number; spacing?: number; shift?: number; after?: number; ruby?: FragmentRuby }
/** 1行。`rubySpace` は、ルビが上の行や枠の端に重ならないよう、行の上に足す高さ。 */
export interface TextLine { fragments: TextFragment[]; width: number; rubySpace?: number }
type LineShape = Pick<TextLine, "fragments" | "rubySpace">;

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

/** 描く縁取り。太さが 0 なら描かない。 */
export function textOutline({ style }: TextNode): BorderEdge | null {
  return style.stroke && style.stroke.width > 0 ? style.stroke : null;
}

/** 横書きの下線の上端と太さ。WebKit が編集画面に描く線と同じく、基準線から太さの半分だけ空け、画素の境目にそろえる。 */
export function underlineBox(baseline: number, fontSize: number): { y: number; height: number } {
  const width = decorationWidth(fontSize);
  return { y: Math.floor(baseline + Math.ceil(width / 2)), height: Math.ceil(width) };
}

/** 横書きの下線と、取り消し線のもとの太さ。WebKit が編集画面に描く線と同じ。 */
export function decorationWidth(fontSize: number): number {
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

export function textLineHeight(node: TextNode, line: LineShape): number {
  return textLineFont(node, line).fontSize * node.style.lineHeight + (line.rubySpace ?? 0);
}

/** 枠の上端から最初の行の上端までの距離。 */
export function textLinesTop(node: TextNode, lines: readonly LineShape[]): number {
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
    const groups: Array<{ units: TextUnit[]; mark: TextMark | null; spaced: boolean }> = [];
    for (const [index, unit] of units.entries()) {
      const mark = markOf(node, unit);
      const spaced = gaps[index] ?? false;
      const last = groups[groups.length - 1];
      // ルビの付いた文字はひとまとまりで、後ろを広げるかは最後の文字で決まる。
      if (last?.mark === mark && (last.spaced === spaced || mark?.ruby)) { last.units.push(unit); last.spaced = spaced; }
      else groups.push({ units: [unit], mark, spaced });
    }
    return groups.map(({ units: grouped, mark, spaced }) => {
      const text = grouped.map((unit) => unit.text).join("");
      const style = textFragmentStyle(node, mark);
      ctx.font = canvasFont(style, style.fontSize);
      const width = ctx.measureText(text).width + (nativeSpacing ? 0 : graphemeSegments(text).length * letterSpacing);
      const ruby = rubyFor(mark, grouped);
      if (!ruby) return { text, mark, spaced, width };
      const fontSize = rubyFontSize(style.fontSize);
      ctx.font = canvasFont(style, fontSize);
      if (nativeSpacing) ctx.letterSpacing = "0px";
      const { length, baseGap, rubyGap, start } = fitRuby({ length: width, count: graphemeSegments(text).length }, { length: ctx.measureText(ruby).width, text: ruby });
      if (nativeSpacing) ctx.letterSpacing = `${letterSpacing}px`;
      return { text, mark, spaced, width: length, spacing: baseGap, shift: baseGap / 2, ruby: { text: ruby, fontSize, spacing: rubyGap, start } };
    });
  }
  const available = wrapWidth - TEXT_PADDING * 2;
  const widthOf = (parts: TextFragment[]) => parts.reduce((width, fragment) => width + fragment.width, 0);
  const measure = (units: TextUnit[]) => widthOf(fragments(units));
  const isJoined = (unit: TextUnit) => isInsideRuby(node.marks, unit);
  const lines: TextLine[] = limitLines(wrapTextUnits(node.content, available, measure, isJoined), node.style.maxLines, (units) => measure(units) <= available)
    .map((units, index, all) => {
      const gaps = isJustified(node, units, all[index + 1]) ? justifiedGaps(units.map((unit) => unit.text)).map((gap, position) => gap && !isJoined(units[position + 1])) : [];
      const natural = fragments(units, gaps);
      const gap = gapWidth(available - widthOf(natural), gaps.filter(Boolean).length);
      const parts = natural.map(({ spaced, ...fragment }): TextFragment => {
        if (!spaced || gap === 0) return fragment;
        if (fragment.ruby) return { ...fragment, after: gap, width: fragment.width + gap };
        return { ...fragment, spacing: gap, width: fragment.width + gap * graphemeSegments(fragment.text).length };
      });
      return { fragments: parts, width: widthOf(parts) };
    });
  addRubySpace(ctx, node, lines);
  ctx.font = baseFont;
  return { lines, nativeSpacing, letterSpacing };
}

/** ルビが上の行の文字か、枠の上の余白を越えるところまで届く行を、足りない分だけ高くする。 */
function addRubySpace(ctx: CanvasRenderingContext2D, node: TextNode, lines: TextLine[]) {
  let above = TEXT_PADDING;
  for (const line of lines) {
    const needed = Math.max(0, ...line.fragments.map(({ mark, ruby }) => ruby ? EM_ASCENT * textFragmentStyle(node, mark).fontSize + ruby.fontSize : 0));
    const baseline = textLineBaseline(ctx, node, line);
    if (needed > above + baseline) line.rubySpace = needed - above - baseline;
    above = textLineHeight(node, line) - textLineBaseline(ctx, node, line) - (1 - EM_ASCENT) * textLineFont(node, line).fontSize;
  }
}

/** 行の左端。揃えに合わせて枠の中に置く。 */
export function textLineLeft(node: TextNode, width: number): number {
  return { left: TEXT_PADDING, center: (node.width - width) / 2, right: node.width - TEXT_PADDING - width }[lineAlign(node)];
}

/** 横書きの文字の並びの位置。`x`・`y` は、要素の左上から見た、書き始めの基準線の点。`length` は文字と下線の幅。 */
export interface PlacedFragment extends TextFragment { x: number; y: number; length: number }

export function placedFragments(ctx: CanvasRenderingContext2D, node: TextNode, lines: readonly TextLine[]): PlacedFragment[] {
  const placed: PlacedFragment[] = [];
  let top = textLinesTop(node, lines);
  for (const line of lines) {
    const y = top + textLineBaseline(ctx, node, line);
    let left = textLineLeft(node, line.width);
    for (const fragment of line.fragments) {
      placed.push({ ...fragment, x: left + (fragment.shift ?? 0), y, length: fragment.width - (fragment.after ?? 0) });
      left += fragment.width;
    }
    top += textLineHeight(node, line);
  }
  return placed;
}

export interface PlacedRuby extends FragmentRuby { x: number; y: number; mark: TextMark | null }

/** ルビを描く位置。`x`・`y` は、要素の左上から見た、書き始めの基準線の点。編集画面と PNG の両方がこの位置に描く。 */
export function placedRubies(ctx: CanvasRenderingContext2D, node: TextNode, lines: readonly TextLine[]): PlacedRuby[] {
  return placedFragments(ctx, node, lines).flatMap(({ ruby, mark, x, y, shift = 0 }) => ruby ? [{ ...ruby, mark, x: x - shift + ruby.start,
    y: y - EM_ASCENT * textFragmentStyle(node, mark).fontSize - (1 - EM_ASCENT) * ruby.fontSize }] : []);
}

/** 行の上端からベースラインまでの距離。編集画面の行ボックスと同じく、行の高さの余りを上下に等しく分ける。 */
export function textLineBaseline(ctx: CanvasRenderingContext2D, node: TextNode, line: LineShape): number {
  const font = textLineFont(node, line);
  ctx.font = canvasFont(font, font.fontSize);
  const { ascent, descent } = textVerticalMetrics(ctx, font.fontSize);
  const space = line.rubySpace ?? 0;
  return space + (textLineHeight(node, line) - space - ascent - descent) / 2 + ascent;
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
