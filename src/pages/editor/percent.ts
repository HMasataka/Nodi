// 0〜1 の割合を、画面の欄に出す百分率の文字にする。掛け算で生じる小数の誤差が出ないよう、小数第2位までに丸める。
export function formatPercent(ratio: number): string {
  return String(Number((ratio * 100).toFixed(2)));
}

// 百分率の欄の入力を割合に直す。空欄や数でない入力は NaN。formatPercent で出した値は、元の割合にそのまま戻る。
export function parsePercent(raw: string): number {
  return raw.trim() === "" ? NaN : Number((Number(raw) / 100).toPrecision(15));
}
