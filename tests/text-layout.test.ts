import assert from "node:assert/strict";
import { test } from "vitest";

import { wrapTextUnits } from "../src/document/textLayout.ts";

/** 1文字 8px として折り返した、行ごとの文字列。 */
function wrap(content: string, width: number): string[] {
  return wrapTextUnits(content, width, (units) => units.reduce((sum, unit) => sum + [...unit.text].length * 8, 0))
    .map((units) => units.map(({ text }) => text).join(""));
}

test("英単語を優先して折り返し、長い単語だけ文字境界で分割する", () => {
  assert.deepEqual(wrap("Hello world", 48), ["Hello", "world"]);
  assert.deepEqual(wrap("ABCDEF", 16), ["AB", "CD", "EF"]);
  assert.deepEqual(wrap("one two three", 64), ["one two", "three"]);
});

test("明示改行・空行・末尾改行と日本語混じりの文章を保つ", () => {
  assert.deepEqual(wrap("Hi\r\n\r\nworld\n", 100), ["Hi", "", "world", ""]);
  assert.deepEqual(wrap("ABC\nDEF", 16), ["AB", "C", "DE", "F"]);
  assert.deepEqual(wrap("ABC日本語XYZ", 32), ["ABC", "日本語", "XYZ"]);
  assert.deepEqual(wrap("A  B", 24), ["A", "B"]);
});

test("結合した絵文字を途中で切らず、枠より幅広い一文字も表示対象に残す", () => {
  assert.deepEqual(wrap("👩‍💻👩‍💻", 24), ["👩‍💻", "👩‍💻"]);
  assert.deepEqual(wrap("大", 2), ["大"]);
});

test("行頭に置かない文字は前の文字と一緒に次の行へ送り、開き括弧は行末に残さない", () => {
  assert.deepEqual(wrap("山川空。海", 24), ["山川", "空。海"]);
  assert.deepEqual(wrap("山川空」。海", 32), ["山川", "空」。海"]);
  assert.deepEqual(wrap("山川「空海」", 24), ["山川", "「空", "海」"]);
  assert.deepEqual(wrap("データー", 24), ["デー", "ター"]);
  assert.deepEqual(wrap("go home.", 56), ["go", "home."], "英単語は途中で分けずに送る");
  assert.deepEqual(wrap("山川 。空", 16), ["山川", "。空"], "空白の後ろでは、そのまま折り返す");
});

test("枠が狭く禁則を守れないときは、文字を失わずに枠の幅で分ける", () => {
  assert.deepEqual(wrap("空。海", 8), ["空", "。", "海"]);
  assert.deepEqual(wrap("「「「空」」」", 16), ["「「", "「空", "」」", "」"]);
  const content = "「ウォッチ」、っと（A.B）。長い international、ー々！";
  for (let width = 0; width <= content.length * 8; width += 8) {
    const lines = wrap(content, width);
    assert.equal(lines.join("").replaceAll(" ", ""), content.replaceAll(" ", ""), `幅 ${width}`);
    if (width >= 8) assert.ok(lines.every((line) => line.length * 8 <= width), `幅 ${width}: ${lines.join("|")}`);
  }
});
