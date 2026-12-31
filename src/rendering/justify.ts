import type { TextNode } from "@/document/types.ts";
import type { TextUnit } from "@/document/textLayout.ts";

const BLANK = /^[ \t]+$/u;
/** 1文字ずつ間を広げる文字。漢字・かな・全角の記号と英数字。 */
const FULL_WIDTH = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303F\uFF00-\uFFEF]/u;

/**
 * 並んだ文字（縦書きでは、まとめて送る文字の組）ごとに、すぐ後ろの間を広げるか。
 * 日本語を含む行は文字の間と単語の間、英文だけの行は単語の間を広げる。英単語の中と、行頭の字下げは広げない。
 */
export function justifiedGaps(texts: readonly string[]): boolean[] {
  const firstVisible = texts.findIndex((text) => !BLANK.test(text));
  return texts.map((text, index) => {
    const next = texts[index + 1];
    if (next === undefined || BLANK.test(next)) return false;
    return BLANK.test(text) ? index > firstVisible && firstVisible >= 0 : FULL_WIDTH.test(text) || FULL_WIDTH.test(next);
  });
}

/** 行の両端を枠にそろえるか。`justify` では、折り返して続く行だけをそろえる。 */
export function isJustified({ content, style }: TextNode, line: readonly TextUnit[], next: readonly TextUnit[] | undefined): boolean {
  if (style.textAlign === "justify-all") return true;
  if (style.textAlign !== "justify" || !line.length || !next?.length) return false;
  return !/[\r\n]/.test(content.slice(line[line.length - 1].end, next[0].start));
}

/** 行の余り `spare` を `count` か所に等しく配った、1か所分の幅。枠の大きさが決まっていないときと、余りがないときは広げない。 */
export function gapWidth(spare: number, count: number): number {
  return count > 0 && Number.isFinite(spare) ? Math.max(0, spare / count) : 0;
}

/** 行を置く側。両端をそろえる指定では、そろえない行を先頭に寄せる。 */
export function lineAlign({ style }: TextNode): "left" | "center" | "right" {
  return style.textAlign === "justify" || style.textAlign === "justify-all" ? "left" : style.textAlign;
}
