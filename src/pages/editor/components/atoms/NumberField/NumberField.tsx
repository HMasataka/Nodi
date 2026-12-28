import type { ComponentProps } from "react";

import { Field } from "@/pages/editor/components/atoms/Field";
import { formatPercent, percentToRatio } from "@/pages/editor/percent.ts";
import { type NumberRange, readNumber } from "@/pages/editor/numberInput.ts";

type NumberFieldProps = Omit<ComponentProps<typeof Field>, "value" | "onCommit"> & {
  /** 欄に出す値。値がないか、まとめる値がそろっていないときは null。 */
  value: number | null;
  /** 0〜1 の割合を、百分率で出し入れする。`range` も百分率で指定する。 */
  percent?: boolean;
  /** 範囲外の値を確定せず元の値に戻す。渡さない欄は範囲外の値も確定し、断る理由は編集のコマンドが出す。 */
  range?: NumberRange;
  onCommit(value: number): void;
  /** 空欄を「値なし」として確定する。渡さない欄は、空欄を元の値に戻す。 */
  onClear?(): void;
};

// 数値の入力欄。空欄と数でない入力は確定せず、元の値に戻す。
export function NumberField({ value, percent = false, range, onCommit, onClear, ...props }: NumberFieldProps) {
  const format = percent ? formatPercent : String;
  const text = value === null ? "" : format(value);
  return <Field type="number" min={range?.min ?? range?.above} max={range?.max} step="any" {...props} value={text} onCommit={(raw) => {
    if (onClear && raw.trim() === "") { onClear(); return; }
    const read = readNumber(raw, range);
    if (read === null) return;
    const next = percent ? percentToRatio(read) : read;
    if (next !== value) onCommit(next);
  }} />;
}
