import { withFontFeatures } from "@/rendering/fontFeatures.ts";
import { canvasFont, markOf, textFragmentStyle } from "@/rendering/textLayout.ts";
import { EM_ASCENT, fitRuby, isInsideRuby, rubyFontSize, rubyFor } from "@/rendering/ruby.ts";
import { gapWidth, isJustified, justifiedGaps, lineAlign } from "@/rendering/justify.ts";
import { graphemeSegments, limitLines, TEXT_PADDING, type TextUnit, verticalAlignOffset, wrapTextUnits } from "@/document/textLayout.ts";
import type { TextMark, TextNode } from "@/document/types.ts";
import { type VerticalCell, verticalCells } from "@/document/verticalText.ts";

/** 文字を測れない環境で使う、半角の文字の幅の割合。 */
const ESTIMATED_HALF_WIDTH = 0.6;

/** 描く文字。`x`・`y` は基準線の始点で、`rotated` ならその点を中心に右へ90度回す。 */
export interface VerticalGlyph { text: string; x: number; y: number; rotated: boolean; mark: TextMark | null; ruby?: true }
/** 同じ装飾が続く範囲。`center` は行の中央の x、`top` と `length` は縦の範囲。 */
export interface VerticalRun { mark: TextMark | null; center: number; top: number; length: number }
export interface VerticalText { glyphs: VerticalGlyph[]; runs: VerticalRun[]; width: number; height: number }

/** 並べる文字の組。`lead` は、長いルビを収めるために前に空ける長さ。`ruby` は、範囲の先頭の組だけが持つ。 */
interface PlacedCell { cell: VerticalCell; text: string; mark: TextMark | null; fontSize: number; width: number; advance: number; lead: number; joined: boolean; ruby?: { cells: PlacedCell[]; gap: number; start: number } }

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
  function measure(text: string, mark: TextMark | null, spaced: boolean, fontSize: number): number {
    const style = { ...textFragmentStyle(node, mark), fontSize };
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
    return groups.flatMap(({ mark, units: grouped }) => {
      const { fontSize } = textFragmentStyle(node, mark);
      const cells = verticalCells(grouped).map((cell): PlacedCell => {
        const text = cell.units.map((unit) => unit.text).join("");
        const width = measure(text, mark, !cell.square, fontSize);
        return { cell, text, mark, fontSize, width, advance: cell.square ? fontSize + letterSpacing : width, lead: 0, joined: isInsideRuby(node.marks, cell.units[0]) };
      });
      const text = rubyFor(mark, grouped);
      return text ? withRuby(cells, text, mark, rubyFontSize(fontSize)) : cells;
    });
  }
  function withRuby(cells: PlacedCell[], text: string, mark: TextMark | null, fontSize: number): PlacedCell[] {
    const units = graphemeSegments(text).map((character, index): TextUnit => ({ text: character, start: index, end: index + 1 }));
    const rubies = verticalCells(units).map((cell): PlacedCell => {
      const content = cell.units.map((unit) => unit.text).join("");
      const width = measure(content, mark, false, fontSize);
      return { cell, text: content, mark, fontSize, width, advance: cell.square ? fontSize : width, lead: 0, joined: false };
    });
    const { baseGap, rubyGap, start } = fitRuby({ length: lengthOf(cells), count: cells.length }, { length: lengthOf(rubies), text });
    return cells.map((cell, index) => ({ ...cell, advance: cell.advance + baseGap, lead: baseGap / 2, ...(index === 0 ? { ruby: { cells: rubies, gap: rubyGap, start } } : {}) }));
  }
  const lengthOf = (cells: PlacedCell[]) => cells.reduce((sum, { advance }) => sum + advance, 0);
  const available = limit - TEXT_PADDING * 2;
  const measureLine = (units: TextUnit[]) => lengthOf(place(units));
  const lines = limitLines(wrapTextUnits(node.content, available, measureLine, (unit) => isInsideRuby(node.marks, unit)), node.style.maxLines, (units) => measureLine(units) <= available).map((units, index, all) => {
    const natural = place(units);
    const gaps = isJustified(node, units, all[index + 1]) ? justifiedGaps(natural.map(({ text }) => text)).map((gap, position) => gap && !natural[position + 1].joined) : [];
    const gap = gapWidth(available - lengthOf(natural), gaps.filter(Boolean).length);
    const cells = natural.map((placed, position) => gaps[position] ? { ...placed, advance: placed.advance + gap } : placed);
    const fontSize = Math.max(...(cells.length ? cells.map((placed) => placed.fontSize) : [node.style.fontSize]));
    // ルビは文字の右に置く。横書きの行の上と同じく、右の行や枠の端に重なる分だけ行を広げる。
    const rubyEdge = Math.max(0, ...cells.map((placed) => placed.ruby ? placed.fontSize / 2 + rubyFontSize(placed.fontSize) : 0));
    return { cells, length: lengthOf(cells), thickness: fontSize * lineHeight, fontSize, rubyEdge, rubySpace: 0 };
  });
  let before = TEXT_PADDING;
  for (const line of lines) {
    line.rubySpace = Math.max(0, line.rubyEdge - before - line.thickness / 2);
    before = (line.thickness - line.fontSize) / 2;
  }
  const glyphs: VerticalGlyph[] = [];
  const runs: VerticalRun[] = [];
  const width = lines.reduce((sum, { thickness, rubySpace }) => sum + thickness + rubySpace, 0) + TEXT_PADDING * 2;
  let right = node.width - TEXT_PADDING - verticalAlignOffset(node.style.verticalAlign, node.width - width);
  function placeGlyph({ cell, text, mark, fontSize, width }: PlacedCell, center: number, top: number, ruby?: true) {
    const kind = ruby ? { ruby } : {};
    if (cell.placement === "rotated") glyphs.push({ text, x: center - (EM_ASCENT - 0.5) * fontSize, y: top, rotated: true, mark, ...kind });
    else if (cell.placement === "upright") {
      const shift = cell.shift * fontSize;
      glyphs.push({ text, x: center - width / 2 + shift, y: top + EM_ASCENT * fontSize - shift, rotated: false, mark, ...kind });
    }
  }
  for (const { cells, length, thickness, rubySpace } of lines) {
    const center = right - rubySpace - thickness / 2;
    right -= rubySpace + thickness;
    let top = { left: TEXT_PADDING, center: (node.height - length) / 2, right: node.height - TEXT_PADDING - length }[lineAlign(node)];
    const lineStart = runs.length;
    for (const placed of cells) {
      const { mark, advance, ruby } = placed;
      if (runs.length === lineStart || runs[runs.length - 1].mark !== mark) runs.push({ mark, center, top, length: 0 });
      runs[runs.length - 1].length += advance;
      placeGlyph(placed, center, top + placed.lead);
      let rubyTop = top + (ruby?.start ?? 0);
      for (const item of ruby?.cells ?? []) {
        placeGlyph(item, center + (placed.fontSize + item.fontSize) / 2, rubyTop, true);
        rubyTop += item.advance + ruby!.gap;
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
