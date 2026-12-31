import type { VerticalAlign } from "@/document/types.ts";

const words = new Intl.Segmenter(undefined, { granularity: "word" });
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** 文字の枠の内側に、上下左右に空ける幅。計測・編集画面・PNG で同じ値を使う。 */
export const TEXT_PADDING = 2;

/** 枠の余り `spare` のうち、行のまとまりの前に空ける量。枠に収まらないときは空けず、先頭の行が必ず見えるようにする。 */
export function verticalAlignOffset(align: VerticalAlign, spare: number): number {
  const room = Math.max(0, spare);
  return { top: 0, middle: room / 2, bottom: room }[align];
}

export function graphemeSegments(text: string): string[] {
  return Array.from(graphemes.segment(text), ({ segment }) => segment);
}

export function graphemeBoundaries(text: string): Set<number> {
  return new Set([...Array.from(graphemes.segment(text), ({ index }) => index), text.length]);
}

export interface TextUnit { text: string; start: number; end: number }

const BLANK = /^[ \t]$/u;
/** 行頭に置かない文字。句読点、閉じ括弧、小書きのかな、長音記号と繰り返しの記号。 */
const NOT_AT_LINE_START = /^[、。，．・：；？！､｡･,.:;?!」』）］｝〕〉》】〙〗”’｣)\]}ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰ-ㇿｧ-ｯーｰ々ゝゞヽヾ]/u;
/** 行末に置かない文字。開き括弧。 */
const NOT_AT_LINE_END = /^[「『（［｛〔〈《【〘〖“‘｢([{]/u;
/** 単語の途中でも改行できる文字。 */
const BREAKS_ANYWHERE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ーｰ]/u;

interface WrapUnit extends TextUnit { word: number }

function canBreakBetween(before: WrapUnit, after: WrapUnit): boolean {
  if (BLANK.test(before.text)) return true;
  if (BLANK.test(after.text) || NOT_AT_LINE_START.test(after.text) || NOT_AT_LINE_END.test(before.text)) return false;
  return before.word !== after.word || (BREAKS_ANYWHERE.test(before.text) && BREAKS_ANYWHERE.test(after.text));
}

/** `next` が入らない行を、改行できる最も後ろの位置で分ける。どこでも分けられないほど枠が狭ければ、禁則より枠を優先して行の終わりで分ける。 */
function breakPosition(line: WrapUnit[], next: WrapUnit, isJoined: (unit: TextUnit) => boolean): number {
  const units = [...line, next];
  const firstVisible = line.findIndex((unit) => !BLANK.test(unit.text));
  for (let position = line.length; position > firstVisible; position--) {
    if (canBreakBetween(units[position - 1], units[position]) && !isJoined(units[position])) return position;
  }
  return line.length;
}

/**
 * 行を `maxLines` までにし、続きがあれば最後の行の末尾に「…」を付ける。`fits` が偽の間は、「…」が入るまで末尾の文字を外す。
 * 「…」の位置は直前の文字と同じにして、その文字の装飾で描く。
 */
export function limitLines(lines: TextUnit[][], maxLines: number | undefined, fits: (units: TextUnit[]) => boolean): TextUnit[][] {
  if (maxLines === undefined || lines.length <= maxLines) return lines;
  const kept = [...lines[maxLines - 1]];
  const shortened = () => {
    const last = kept[kept.length - 1];
    return [...kept, { text: "…", start: last?.start ?? -1, end: last?.end ?? -1 }];
  };
  while (kept.length && (BLANK.test(kept[kept.length - 1].text) || !fits(shortened()))) kept.pop();
  return [...lines.slice(0, maxLines - 1), shortened()];
}

/** 本文を幅で折り返す。`isJoined` が真の文字の前では、枠より長いとき以外は改行しない。 */
export function wrapTextUnits(content: string, width: number, measure: (units: TextUnit[]) => number, isJoined: (unit: TextUnit) => boolean = () => false): TextUnit[][] {
  const lines: TextUnit[][] = [];
  const availableWidth = Math.max(0, width);
  const fits = (units: TextUnit[]) => measure(units) <= availableWidth;
  function pushLine(units: WrapUnit[]) {
    lines.push(units.map(({ text, start, end }) => ({ text, start, end })));
  }
  function layoutParagraph(paragraph: string, offset: number) {
    let line: WrapUnit[] = [];
    // 行を1つ終え、次の行へ送る文字を残す。空白だけの行は捨てる。
    function finishLine(position: number) {
      const finished = line.slice(0, position);
      line = line.slice(position);
      // 折り返しで行末になった空白は描かず、明示改行の空行は別に残す。
      while (finished.length && BLANK.test(finished[finished.length - 1].text)) finished.pop();
      if (finished.length) pushLine(finished);
    }
    for (const { segment: word, index } of words.segment(paragraph)) {
      const units = Array.from(graphemes.segment(word), ({ segment, index: position }) => ({
        text: segment, start: offset + index + position, end: offset + index + position + segment.length, word: index,
      }));
      if (fits([...line, ...units])) { line.push(...units); continue; }
      if (/^[ \t]+$/u.test(word)) { finishLine(line.length); continue; }
      // 行の全体が、枠より長いひとまとまりの途中なら、単語の前で改行せず、入るところまで1文字ずつ詰める。
      const insideJoined = isJoined(units[0]) && line.slice(1).every(isJoined);
      if (line.length && !insideJoined) finishLine(breakPosition(line, units[0], isJoined));
      if (fits([...line, ...units])) { line.push(...units); continue; }
      for (const unit of units) {
        while (line.length && !fits([...line, unit])) finishLine(breakPosition(line, unit, isJoined));
        line.push(unit);
      }
    }
    pushLine(line);
  }
  let offset = 0;
  for (const match of content.matchAll(/\r\n?|\n/g)) {
    layoutParagraph(content.slice(offset, match.index), offset);
    offset = match.index + match[0].length;
  }
  layoutParagraph(content.slice(offset), offset);
  return lines;
}
