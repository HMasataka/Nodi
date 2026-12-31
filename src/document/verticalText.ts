import type { TextUnit } from "@/document/textLayout.ts";

/** 縦書きの1文字か1組の置き方。`upright` は立てたまま、`rotated` は右に90度回す。`space` は送るだけで描かない。 */
export type VerticalPlacement = "upright" | "rotated" | "space";
export interface VerticalCell {
  units: TextUnit[];
  placement: VerticalPlacement;
  /** 送る量を文字サイズと同じにするか。欧文の並びと半角の空白は、測った幅で送る。 */
  square: boolean;
  /** 横書きの字形の位置から、右上へずらす量（文字サイズに対する割合）。 */
  shift: number;
}

/** 空白を除く半角の英数字と記号。続いた並びを1つの単位として向きを決める。 */
const HALF_WIDTH = /^[!-~]$/u;
/** 立てる文字。漢字・かな・ハングル・全角形・囲み文字・絵文字。これ以外の文字（欧文など）は回す。 */
const UPRIGHT = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Extended_Pictographic}\p{Regional_Indicator}\u2460-\u24FF\u2500-\u27BF\u3000-\u33FF\uFE30-\uFE4F\uFF01-\uFFEE]/u;
/** 全角でも、縦書きでは向きが変わる文字。長音記号・括弧・ダッシュ・三点リーダー・波線など。 */
const ROTATED_FULL_WIDTH = /^[ーｰ（）「」『』【】〈〉《》〔〕〖〗〘〙｛｝［］｢｣：；＝～〜＿｜￣—―…‥]/u;
const PUNCTUATION = /^[、。，．]/u;
const SMALL_KANA = /^[ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰ-ㇿ]/u;
/** 句読点は枠の左下にある字形を右上へ、小書きのかなは少しだけ右上へ動かす。 */
const PUNCTUATION_SHIFT = 0.6;
const SMALL_KANA_SHIFT = 0.1;

const cell = (units: TextUnit[], placement: VerticalPlacement, square: boolean, shift = 0): VerticalCell => ({ units, placement, square, shift });

function fullWidthCell(unit: TextUnit): VerticalCell | null {
  if (/^[ \t]/u.test(unit.text)) return cell([unit], "space", false);
  if (ROTATED_FULL_WIDTH.test(unit.text)) return cell([unit], "rotated", true);
  if (PUNCTUATION.test(unit.text)) return cell([unit], "upright", true, PUNCTUATION_SHIFT);
  if (SMALL_KANA.test(unit.text)) return cell([unit], "upright", true, SMALL_KANA_SHIFT);
  return UPRIGHT.test(unit.text) ? cell([unit], "upright", true) : null;
}

/** 1行の文字を、縦書きで1つずつ置く単位に分ける。2桁までの半角数字は横に並べて1文字分に収め、それ以外の半角の並びは回す。 */
export function verticalCells(units: readonly TextUnit[]): VerticalCell[] {
  const cells: VerticalCell[] = [];
  let run: TextUnit[] = [];
  function finishRun() {
    if (run.length === 0) return;
    const digits = /^[0-9]{1,2}$/u.test(run.map((unit) => unit.text).join(""));
    cells.push(cell(run, digits ? "upright" : "rotated", digits));
    run = [];
  }
  for (const unit of units) {
    const full = HALF_WIDTH.test(unit.text) ? null : fullWidthCell(unit);
    if (!full) { run.push(unit); continue; }
    finishRun();
    cells.push(full);
  }
  finishRun();
  return cells;
}
