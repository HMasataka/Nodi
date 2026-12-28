/** 受け付ける数の範囲。`above` はその値を含まない下限。 */
export type NumberRange = { min?: number; above?: number; max?: number; integer?: boolean };

// 数値の欄の入力を読み取る。空欄、有限の数でない入力、範囲外の値は null。整数だけの欄では、小数点や指数を使った書き方も受け付けない。
export function readNumber(raw: string, { min = -Infinity, above = -Infinity, max = Infinity, integer = false }: NumberRange = {}): number | null {
  const text = raw.trim();
  const value = Number(text);
  if (text === "" || !Number.isFinite(value) || (integer && !/^-?\d+$/.test(text))) return null;
  return value >= min && value > above && value <= max ? value : null;
}
