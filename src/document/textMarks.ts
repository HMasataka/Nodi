import { isFontWeight } from "@/document/fonts.ts";
import { isPositive } from "@/document/numbers.ts";
import { sameValue } from "@/document/sameValue.ts";
import { validColor } from "@/document/colorRef.ts";
import { graphemeBoundaries, graphemeSegments } from "@/document/textLayout.ts";
import { type TextMark, type TextMarkPatch, type TextNode } from "@/document/types.ts";

const STYLE_KEYS = ["color", "fontWeight", "fontSize", "fontFamily", "underline", "strikethrough", "ruby", "code"] as const;
const MARK_KEYS = new Set<string>(["start", "end", ...STYLE_KEYS]);

/** 文字サイズと書体の値の問題。文書に書体があるかは、呼び出し側で確かめる。 */
function fontValueIssue({ fontSize, fontFamily }: TextMarkPatch): string | null {
  if (fontSize !== undefined && fontSize !== null && !isPositive(fontSize)) return "装飾の文字サイズは正の有限値で指定してください";
  if (fontFamily !== undefined && fontFamily !== null && (typeof fontFamily !== "string" || fontFamily === "")) return "装飾の書体が不正です";
  return null;
}

function rubyIssue(ruby: TextMarkPatch["ruby"]): string | null {
  return ruby === undefined || ruby === null || (typeof ruby === "string" && ruby.trim() !== "" && !/[\r\n]/.test(ruby)) ? null : "ルビは改行を含まない1文字以上の文字列で指定してください";
}

/** `min` から `max` までに収まる、空でない範囲か。 */
function isRangeWithin(start: number, end: number, min: number, max: number): boolean {
  return Number.isInteger(start) && Number.isInteger(end) && min <= start && start < end && end <= max;
}

export function textMarkIssue(content: string, marks: TextMark[]): string | null {
  if (!Array.isArray(marks)) return "装飾範囲は配列で指定してください";
  const boundaries = graphemeBoundaries(content);
  let previousEnd = 0;
  for (const mark of marks) {
    if (!mark || typeof mark !== "object" || Array.isArray(mark) || Object.keys(mark).some((key) => !MARK_KEYS.has(key))) {
      return "装飾範囲の形式が不正です";
    }
    if (!isRangeWithin(mark.start, mark.end, previousEnd, content.length)) {
      return "装飾範囲の順序または位置が不正です";
    }
    if (!boundaries.has(mark.start) || !boundaries.has(mark.end)) return "装飾範囲は文字の境界で指定してください";
    if (mark.color !== undefined && !validColor(mark.color)) return "装飾の文字色が不正です";
    if (mark.fontWeight !== undefined && !isFontWeight(mark.fontWeight)) {
      return "装飾の文字の太さが不正です";
    }
    const valueIssue = fontValueIssue(mark) ?? rubyIssue(mark.ruby);
    if (valueIssue) return valueIssue;
    if (mark.underline !== undefined && mark.underline !== true) return "下線の指定が不正です";
    if (mark.strikethrough !== undefined && mark.strikethrough !== true) return "取り消し線の指定が不正です";
    if (mark.code !== undefined && mark.code !== true) return "コードの指定が不正です";
    if (STYLE_KEYS.every((key) => mark[key] === undefined)) return "装飾を一つ以上指定してください";
    previousEnd = mark.end;
  }
  return null;
}

export function remapTextMarks(before: string, after: string, marks: TextMark[]): TextMark[] {
  const oldCharacters = graphemeSegments(before);
  const newCharacters = graphemeSegments(after);
  let prefix = 0;
  while (prefix < Math.min(oldCharacters.length, newCharacters.length) && oldCharacters[prefix] === newCharacters[prefix]) prefix++;
  let suffix = 0;
  while (suffix < Math.min(oldCharacters.length, newCharacters.length) - prefix &&
    oldCharacters[oldCharacters.length - 1 - suffix] === newCharacters[newCharacters.length - 1 - suffix]) suffix++;
  const start = oldCharacters.slice(0, prefix).join("").length;
  const oldEnd = before.length - oldCharacters.slice(oldCharacters.length - suffix).join("").length;
  const newEnd = after.length - newCharacters.slice(newCharacters.length - suffix).join("").length;
  const delta = newEnd - oldEnd;
  const updated: TextMark[] = [];
  for (const mark of marks) {
    if (mark.end <= start) updated.push({ ...mark });
    else if (mark.start >= oldEnd) updated.push({ ...mark, start: mark.start + delta, end: mark.end + delta });
    else if (mark.start <= start && mark.end >= oldEnd) {
      if (mark.start < mark.end + delta) updated.push({ ...mark, end: mark.end + delta });
    } else {
      if (mark.start < start) updated.push({ ...mark, end: start });
      if (mark.end > oldEnd) updated.push({ ...mark, start: newEnd, end: mark.end + delta });
    }
  }
  return updated;
}

const PATCH_KEYS = new Set<string>(STYLE_KEYS);

export function textMarkPatchIssue(content: string, start: number, end: number, patch: TextMarkPatch): string | null {
  if (typeof content !== "string" || !isRangeWithin(start, end, 0, content.length)) return "装飾する文字範囲が不正です";
  const boundaries = graphemeBoundaries(content);
  if (!boundaries.has(start) || !boundaries.has(end)) return "装飾する文字範囲が不正です";
  if (!patch || typeof patch !== "object" || Array.isArray(patch) ||
    Object.keys(patch).length === 0 || Object.keys(patch).some((key) => !PATCH_KEYS.has(key)) ||
    Object.values(patch).every((value) => value === undefined)) return "装飾の変更内容が不正です";
  if (patch.color !== undefined && patch.color !== null && !validColor(patch.color)) return "装飾の文字色が不正です";
  if (patch.fontWeight !== undefined && patch.fontWeight !== null &&
    !isFontWeight(patch.fontWeight)) return "装飾の文字の太さが不正です";
  const valueIssue = fontValueIssue(patch) ?? rubyIssue(patch.ruby);
  if (valueIssue) return valueIssue;
  if (patch.underline !== undefined && typeof patch.underline !== "boolean") return "下線の指定が不正です";
  if (patch.strikethrough !== undefined && typeof patch.strikethrough !== "boolean") return "取り消し線の指定が不正です";
  if (patch.code !== undefined && typeof patch.code !== "boolean") return "コードの指定が不正です";
  return null;
}

function sameStyle(a: TextMark, b: TextMark): boolean {
  return STYLE_KEYS.every((key) => sameValue(a[key], b[key]));
}

/**
 * 範囲の装飾を変える。ルビの付いた範囲は途中で分けず、一部だけを選んでいても全体の装飾を変える。
 * ルビを付ける範囲の装飾がそろっていなければ、先頭の文字の装飾にそろえる。
 */
export function patchTextMarks(marks: TextMark[], start: number, end: number, patch: TextMarkPatch): TextMark[] {
  const { ruby, ...others } = patch;
  const touched = marks.filter((mark) => mark.ruby !== undefined && mark.start < end && start < mark.end);
  if (ruby === undefined) return patchStyles(marks, Math.min(start, ...touched.map((mark) => mark.start)), Math.max(end, ...touched.map((mark) => mark.end)), others);
  const plain = marks.flatMap((mark) => {
    if (!touched.includes(mark)) return [mark];
    const { ruby: _removed, ...rest } = mark;
    return Object.keys(rest).length > 2 ? [rest] : [];
  });
  const styled = patchStyles(plain, start, end, others);
  if (ruby === null) return styled;
  const { start: _start, end: _end, ...style } = styled.find((mark) => mark.start <= start && start < mark.end) ?? { start, end };
  const outside = styled.flatMap((mark) => [...(mark.start < start ? [{ ...mark, end: Math.min(mark.end, start) }] : []), ...(mark.end > end ? [{ ...mark, start: Math.max(mark.start, end) }] : [])]);
  return [...outside, { ...style, start, end, ruby }].sort((a, b) => a.start - b.start);
}

function patchStyles(marks: TextMark[], start: number, end: number, patch: TextMarkPatch): TextMark[] {
  const boundaries = [...new Set([start, end, ...marks.flatMap((mark) => [mark.start, mark.end])])].sort((a, b) => a - b);
  const updated: TextMark[] = [];
  for (let index = 0; index < boundaries.length - 1; index++) {
    const from = boundaries[index];
    const to = boundaries[index + 1];
    const existing = marks.find((mark) => mark.start <= from && mark.end >= to);
    const selected = from >= start && to <= end;
    if (!existing && !selected) continue;
    const valueOf = <Key extends keyof TextMarkPatch>(key: Key): TextMarkPatch[Key] => selected && patch[key] !== undefined ? patch[key] : existing?.[key];
    const style = { color: valueOf("color"), fontWeight: valueOf("fontWeight"), fontSize: valueOf("fontSize"), fontFamily: valueOf("fontFamily"),
      underline: valueOf("underline"), strikethrough: valueOf("strikethrough"), code: valueOf("code") };
    const next: TextMark = { start: from, end: to, ...(existing?.ruby === undefined ? {} : { ruby: existing.ruby }) };
    if (style.color) next.color = style.color;
    if (style.fontWeight) next.fontWeight = style.fontWeight;
    if (style.fontSize) next.fontSize = style.fontSize;
    if (style.fontFamily) next.fontFamily = style.fontFamily;
    if (style.underline) next.underline = true;
    if (style.strikethrough) next.strikethrough = true;
    if (style.code) next.code = true;
    if (Object.keys(next).length === 2) continue;
    const previous = updated[updated.length - 1];
    if (previous?.end === from && next.ruby === undefined && sameStyle(previous, next)) previous.end = to;
    else updated.push(next);
  }
  return updated;
}

export function rangeHasMark(marks: TextMark[], start: number, end: number, matches: (mark: TextMark | undefined) => boolean): boolean {
  if (start >= end) return false;
  const boundaries = [...new Set([start, end, ...marks.flatMap((mark) => [mark.start, mark.end])
    .filter((position) => position > start && position < end)])].sort((a, b) => a - b);
  return boundaries.slice(0, -1).every((from, index) => matches(marks.find((mark) => mark.start <= from && mark.end >= boundaries[index + 1])));
}

/** 装飾の範囲で使う書体。 */
export function markFontFamilies(marks: readonly TextMarkPatch[]): string[] {
  return marks.flatMap(({ fontFamily }) => fontFamily ? [fontFamily] : []);
}

/** 1行に収まる本文の、行の高さを決める文字サイズ。 */
export function largestFontSize({ content, marks = [], style }: TextNode): number {
  const marked = marks.reduce((length, mark) => length + mark.end - mark.start, 0);
  return Math.max(...marks.map((mark) => mark.fontSize ?? style.fontSize), ...(marked < content.length ? [style.fontSize] : []));
}
