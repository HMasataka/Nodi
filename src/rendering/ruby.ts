import { graphemeSegments } from "@/document/textLayout.ts";
import type { TextMark } from "@/document/types.ts";
import type { TextUnit } from "@/document/textLayout.ts";

/** 全角の文字の枠の、基準線から上の割合。 */
export const EM_ASCENT = 0.88;
const RUBY_SCALE = 0.5;
/** 1文字ずつ間を空けて並べるルビ。欧文を含むルビは、つづりが離れないようまとめて中央に置く。 */
const SPREADABLE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u30FF]+$/u;

export function rubyFontSize(fontSize: number): number {
  return fontSize * RUBY_SCALE;
}

/** 直前の文字と同じルビの範囲にあり、間で改行も字間の調整もしない文字か。 */
export function isInsideRuby(marks: readonly TextMark[] | undefined, unit: TextUnit): boolean {
  return marks?.some((mark) => mark.ruby !== undefined && mark.start < unit.start && unit.end <= mark.end) ?? false;
}

/** 親文字 `units` に振るルビ。範囲が枠より長く途中で折り返したときは、親文字の数に合わせてルビも分ける。 */
export function rubyFor(mark: TextMark | null, units: readonly TextUnit[]): string {
  if (!mark?.ruby || units.length === 0) return "";
  const characters = graphemeSegments(mark.ruby);
  const position = (offset: number) => Math.round((characters.length * (offset - mark.start)) / (mark.end - mark.start));
  return characters.slice(position(units[0].start), position(units[units.length - 1].end)).join("");
}

/**
 * 長さ `base` の親文字に長さ `ruby` のルビを重ねたときの、1文字ごとに足す間。短いほうを広げ、両端には半分ずつ空ける。
 * `start` はルビの書き始めまでの距離。
 */
export function fitRuby(base: { length: number; count: number }, ruby: { length: number; text: string }): { length: number; baseGap: number; rubyGap: number; start: number } {
  const length = Math.max(base.length, ruby.length);
  const baseGap = (length - base.length) / base.count;
  const spare = length - ruby.length;
  if (!SPREADABLE.test(ruby.text)) return { length, baseGap, rubyGap: 0, start: spare / 2 };
  const rubyGap = spare / graphemeSegments(ruby.text).length;
  return { length, baseGap, rubyGap, start: rubyGap / 2 };
}
