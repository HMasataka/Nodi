import type { Color } from "@/document/types.ts";
import { readNumber } from "@/pages/editor/numberInput.ts";
import { useDraft } from "@/pages/editor/hooks/useDraft.ts";
import { alphaByte, rgbColor, withAlphaByte, withRgbColor } from "@/document/color.ts";
import { useColorResolver, usePalette } from "@/pages/editor/colorContext.ts";

export function ColorField({ label, value, fallback, disabled = false, onChange }: {
  label: string; value: Color | null; fallback: Color; disabled?: boolean; onChange(color: Color): void;
}) {
  const resolve = useColorResolver();
  const palette = usePalette();
  const current = resolve(value ?? fallback);
  const isRef = value !== null && typeof value === "object";
  // 削除済みの色は、参照しているときだけ選択肢に残す。
  const options = palette.filter((color) => !color.deleted || (isRef && color.id === value.id));
  const rgb = useDraft(rgbColor(current), (next) => onChange(withRgbColor(current, next)));
  const alpha = useDraft(String(alphaByte(current)), (raw) => {
    const next = readNumber(raw, { min: 0, max: 255, integer: true });
    if (next !== null && next !== alphaByte(current)) onChange(withAlphaByte(current, next));
  });
  return <div className="color-field">
    <label>{label}
      <input className="text-input" type="color" {...rgb} disabled={disabled} />
    </label>
    <label>α（0–255）
      <input className="text-input" type="number" min="0" max="255" step="1" {...alpha} disabled={disabled} />
    </label>
    {options.length > 0 && <label className="color-palette-select">パレット
      <select value={isRef ? value.id : ""} disabled={disabled}
        onChange={(event) => {
          const id = event.currentTarget.value;
          onChange(id === "" ? current : { type: "palette", id });
        }}>
        <option value="">直接指定</option>
        {options.map((color) => <option key={color.id} value={color.id}>{color.deleted ? "削除済み" : color.name}</option>)}
      </select>
    </label>}
  </div>;
}
