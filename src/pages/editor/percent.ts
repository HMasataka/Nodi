// 0〜1 の割合を、画面の欄に出す百分率の文字にする。掛け算で生じる小数の誤差が出ないよう、小数第2位までに丸める。
export function formatPercent(ratio: number): string {
  return String(Number((ratio * 100).toFixed(2)));
}

// 百分率を割合に直す。formatPercent で出した値は、元の割合にそのまま戻る。
export function percentToRatio(percent: number): number {
  return Number((percent / 100).toPrecision(15));
}
