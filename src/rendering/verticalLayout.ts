import { withFontFeatures } from "@/rendering/fontFeatures.ts";
import { canvasFont, markOf, textFragmentStyle } from "@/rendering/textLayout.ts";
import { gapWidth, isJustified, justifiedGaps, lineAlign } from "@/rendering/justify.ts";
import { graphemeSegments, limitLines, TEXT_PADDING, type TextUnit, verticalAlignOffset, wrapTextUnits } from "@/document/textLayout.ts";
import type { TextMark, TextNode } from "@/document/types.ts";
import { type VerticalCell, verticalCells } from "@/document/verticalText.ts";

/** 全角の文字の枠の、基準線から上の割合。文字を回したときも、この枠の中央を行の中央に合わせる。 */
const EM_ASCENT = 0.88;
/** 文字を測れない環境で使う、半角の文字の幅の割合。 */
const ESTIMATED_HALF_WIDTH = 0.6;

/** 描く文字。`x`・`y` は基準線の始点で、`rotated` ならその点を中心に右へ90度回す。 */
export interface VerticalGlyph { text: string; x: number; y: number; rotated: boolean; mark: TextMark | null }
/** 同じ装飾が続く範囲。`center` は行の中央の x、`top` と `length` は縦の範囲。 */
export interface VerticalRun { mark: TextMark | null; center: number; top: number; length: number }
export interface VerticalText { glyphs: VerticalGlyph[]; runs: VerticalRun[]; width: number; height: number }

interface PlacedCell { cell: VerticalCell; text: string; mark: TextMark | null; fontSize: number; width: number; advance: number }

/** 行を折り返す長さ。高さを内容に合わせる要素は、最大の高さがなければ折り返さない。 */
function wrapLength(node: TextNode): number {
  return node.heightConstraint.mode === "hug" ? node.heightConstraint.max ?? Number.POSITIVE_INFINITY : node.height;
}

/** 縦書きの文字の位置と、内容に必要な大きさ。編集画面と PNG の両方がこの位置に描く。`ctx` がなければ幅を見積もる。 */
export function layoutVerticalText(ctx: CanvasRenderingContext2D | null, node: TextNode, limit = wrapLength(node)): VerticalText {
  return ctx ? withFontFeatures(ctx, node, () => layoutLines(ctx, node, limit)) : layoutLines(ctx, node, limit);
}

function layoutLines(ctx: CanvasRenderingContext2D | null, node: TextNode, limit: number): VerticalText {
  const { letterSpacing, lineHeight } = node.style;
  function measure(text: string, mark: TextMark | null, spaced: boolean): number {
    const style = textFragmentStyle(node, mark);
    if (!ctx) return graphemeSegments(text).length * style.fontSize * ESTIMATED_HALF_WIDTH;
    ctx.font = canvasFont(style, style.fontSize);
    const native = "letterSpacing" in ctx;
    if (native) ctx.letterSpacing = `${spaced ? letterSpacing : 0}px`;
    return ctx.measureText(text).width + (spaced && !native ? graphemeSegments(text).length * letterSpacing : 0);
  }
  function place(units: TextUnit[]): PlacedCell[] {
    // 装飾の境目で分け、1つの単位の中で見た目が変わらないようにする。
    const groups: { mark: TextMark | null; units: TextUnit[] }[] = [];
    for (const unit of units) {
      const mark = markOf(node, unit);
      const last = groups[groups.length - 1];
      if (last?.mark === mark) last.units.push(unit);
      else groups.push({ mark, units: [unit] });
    }
    return groups.flatMap(({ mark, units: grouped }) => verticalCells(grouped).map((cell) => {
      const text = cell.units.map((unit) => unit.text).join("");
      const { fontSize } = textFragmentStyle(node, mark);
      const width = measure(text, mark, !cell.square);
      return { cell, text, mark, fontSize, width, advance: cell.square ? fontSize + letterSpacing : width };
    }));
  }
  const lengthOf = (cells: PlacedCell[]) => cells.reduce((sum, { advance }) => sum + advance, 0);
  const available = limit - TEXT_PADDING * 2;
  const measureLine = (units: TextUnit[]) => lengthOf(place(units));
  const lines = limitLines(wrapTextUnits(node.content, available, measureLine), node.style.maxLines, (units) => measureLine(units) <= available).map((units, index, all) => {
    const natural = place(units);
    const gaps = isJustified(node, units, all[index + 1]) ? justifiedGaps(natural.map(({ text }) => text)) : [];
    const gap = gapWidth(available - lengthOf(natural), gaps.filter(Boolean).length);
    const cells = natural.map((placed, position) => gaps[position] ? { ...placed, advance: placed.advance + gap } : placed);
    return { cells, length: lengthOf(cells), thickness: Math.max(...(cells.length ? cells.map(({ fontSize }) => fontSize) : [node.style.fontSize])) * lineHeight };
  });
  const glyphs: VerticalGlyph[] = [];
  const runs: VerticalRun[] = [];
  const width = lines.reduce((sum, { thickness }) => sum + thickness, 0) + TEXT_PADDING * 2;
  let right = node.width - TEXT_PADDING - verticalAlignOffset(node.style.verticalAlign, node.width - width);
  for (const { cells, length, thickness } of lines) {
    const center = right - thickness / 2;
    right -= thickness;
    let top = { left: TEXT_PADDING, center: (node.height - length) / 2, right: node.height - TEXT_PADDING - length }[lineAlign(node)];
    const lineStart = runs.length;
    for (const { cell, text, mark, fontSize, width, advance } of cells) {
      if (runs.length === lineStart || runs[runs.length - 1].mark !== mark) runs.push({ mark, center, top, length: 0 });
      runs[runs.length - 1].length += advance;
      if (cell.placement === "rotated") glyphs.push({ text, x: center - (EM_ASCENT - 0.5) * fontSize, y: top, rotated: true, mark });
      else if (cell.placement === "upright") {
        const shift = cell.shift * fontSize;
        glyphs.push({ text, x: center - width / 2 + shift, y: top + EM_ASCENT * fontSize - shift, rotated: false, mark });
      }
      top += advance;
    }
  }
  return { glyphs, runs, width, height: Math.max(0, ...lines.map(({ length }) => length)) + TEXT_PADDING * 2 };
}

/** 下線の位置。文字の枠の右側に引く。 */
export function verticalUnderlineX(node: TextNode, { mark, center }: VerticalRun): number {
  return center + textFragmentStyle(node, mark).fontSize / 2 + 1;
}
