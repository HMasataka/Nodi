import { FONT_WEIGHTS, type FontFeature, TEXT_FONT_FAMILIES, type TextAlign, type TextNode, type TextStyle, type TextStylePatch, type VerticalAlign, type WritingMode } from "@/document/types";

import { Checkbox } from "@/pages/editor/components/atoms/Checkbox";
import { fontFamilyLabel } from "@/pages/editor/fontFamilyLabel.ts";
import { FontPickerField } from "@/pages/editor/components/molecules/FontPicker";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import { VariableBinding, type VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";

type FontFamily = TextStyle["fontFamily"];

export const WEIGHT_OPTIONS = FONT_WEIGHTS.map((weight) => ({ value: String(weight), label: String(weight) }));
const WEIGHTS = WEIGHT_OPTIONS;
const JUSTIFIES: readonly { value: TextAlign; label: string }[] = [{ value: "justify", label: "両端" }, { value: "justify-all", label: "均等" }];
const ALIGNS: typeof JUSTIFIES = [{ value: "left", label: "左" }, { value: "center", label: "中央" }, { value: "right", label: "右" }, ...JUSTIFIES];
const VERTICAL_ALIGNS: typeof ALIGNS = [{ value: "left", label: "上" }, { value: "center", label: "中央" }, { value: "right", label: "下" }, ...JUSTIFIES];
const POSITIONS: readonly { value: VerticalAlign; label: string }[] = [{ value: "top", label: "上" }, { value: "middle", label: "中央" }, { value: "bottom", label: "下" }];
const VERTICAL_POSITIONS: typeof POSITIONS = [{ value: "top", label: "右" }, { value: "middle", label: "中央" }, { value: "bottom", label: "左" }];
const FEATURES: readonly { value: FontFeature; label: string }[] = [{ value: "tnum", label: "等幅数字" }, { value: "palt", label: "文字詰め" }];
const MODES: readonly { value: WritingMode; label: string }[] = [{ value: "horizontal", label: "横書き" }, { value: "vertical", label: "縦書き" }];

// 書体の候補。組み込みの書体のあとに、文書に埋め込んだフォントのファミリ名を並べる。
export function fontFamilyOptions(embedded: readonly string[]): { value: FontFamily; label: string }[] {
  return [...TEXT_FONT_FAMILIES, ...embedded].map((family) => ({ value: family, label: fontFamilyLabel(family) }));
}

// 書体、サイズと太さ、行高と字間、組み方向、揃え、行の位置、最大行数、字形の機能を並べる。
// フォントの変数は書体と太さを一組で持つので、書体と太さの欄が同じ変数を指す。
export function TextStyleEditor({ node: { style }, fontFamilies = [], onChange, binding }: { node: TextNode; fontFamilies?: readonly string[]; onChange(style: TextStylePatch): void; binding?: VariableBindings }) {
  const bind = (target: "font" | "fontSize") => binding ? (id: string | null) => binding.onBind(target, id) : undefined;
  const size = <Overridable paths={["style.fontSize", "variableRefs.fontSize"]}>
    <VariableBinding label={OVERRIDE_LABELS["style.fontSize"]} type="number" variables={binding?.variables} boundId={binding?.refs?.fontSize} onBind={bind("fontSize")}>
      <NumberField className="is-wider-label" label={OVERRIDE_LABELS["style.fontSize"]} min="1" value={style.fontSize} onCommit={(fontSize) => onChange({ fontSize })} />
    </VariableBinding>
  </Overridable>;
  const weight = <Overridable paths={["style.fontWeight", "variableRefs.font"]}>
    <VariableBinding label={OVERRIDE_LABELS["style.fontWeight"]} type="font" variables={binding?.variables} boundId={binding?.refs?.font} onBind={bind("font")}>
      <SelectField className="is-wide-label" label={OVERRIDE_LABELS["style.fontWeight"]} value={String(style.fontWeight)} options={WEIGHTS} onChange={(value) => onChange({ fontWeight: Number(value) })} />
    </VariableBinding>
  </Overridable>;
  const lineHeight = <Overridable paths={["style.lineHeight"]}>
    <NumberField className="is-wide-label" label={OVERRIDE_LABELS["style.lineHeight"]} min="0.1" value={style.lineHeight} onCommit={(lineHeight) => onChange({ lineHeight })} />
  </Overridable>;
  const letterSpacing = <Overridable paths={["style.letterSpacing"]}>
    <NumberField className="is-wide-label" label={OVERRIDE_LABELS["style.letterSpacing"]} value={style.letterSpacing} onCommit={(letterSpacing) => onChange({ letterSpacing })} />
  </Overridable>;
  return <div className="text-style-fields">
    <Overridable paths={["style.fontFamily", "variableRefs.font"]}>
      <VariableBinding label={OVERRIDE_LABELS["style.fontFamily"]} type="font" variables={binding?.variables} boundId={binding?.refs?.font} onBind={bind("font")}>
        <FontPickerField label={OVERRIDE_LABELS["style.fontFamily"]} value={style.fontFamily} families={fontFamilies} onChange={(fontFamily) => onChange({ fontFamily })} />
      </VariableBinding>
    </Overridable>
    {/* 変数を参照しているときは、変数の名前が切れないようサイズを1行に置き、太さと行高を組にする。 */}
    {binding?.refs?.fontSize !== undefined || binding?.refs?.font !== undefined ? <>
      {size}
      <div className="field-pair">{weight}{lineHeight}</div>
      {letterSpacing}
    </> : <>
      <div className="field-pair">{size}{weight}</div>
      <div className="field-pair">{lineHeight}{letterSpacing}</div>
    </>}
    <Overridable paths={["style.writingMode"]}>
      <Segmented<WritingMode> label={OVERRIDE_LABELS["style.writingMode"]} value={style.writingMode} options={MODES} onChange={(writingMode) => onChange({ writingMode })} />
    </Overridable>
    <Overridable paths={["style.textAlign"]}>
      <Segmented<TextAlign> label={OVERRIDE_LABELS["style.textAlign"]} value={style.textAlign} options={style.writingMode === "vertical" ? VERTICAL_ALIGNS : ALIGNS} onChange={(textAlign) => onChange({ textAlign })} />
    </Overridable>
    <Overridable paths={["style.verticalAlign"]}>
      <Segmented<VerticalAlign> label={OVERRIDE_LABELS["style.verticalAlign"]} value={style.verticalAlign} options={style.writingMode === "vertical" ? VERTICAL_POSITIONS : POSITIONS} onChange={(verticalAlign) => onChange({ verticalAlign })} />
    </Overridable>
    <Overridable paths={["style.maxLines"]}>
      <NumberField className="is-wide-label" label={OVERRIDE_LABELS["style.maxLines"]} range={{ min: 1, integer: true }} step="1" placeholder="なし" value={style.maxLines ?? null}
        onCommit={(maxLines) => onChange({ maxLines })} onClear={() => onChange({ maxLines: null })} />
    </Overridable>
    <Overridable paths={["style.fontFeatures"]}>
      <div className="font-feature-fields" role="group" aria-label={OVERRIDE_LABELS["style.fontFeatures"]}>
        {/* 文字詰めは縦書きでは効かない。 */}
        {FEATURES.filter(({ value }) => value !== "palt" || style.writingMode === "horizontal").map(({ value, label }) => <Checkbox key={value} label={label} checked={style.fontFeatures?.includes(value) ?? false}
          onChange={(checked) => onChange({ fontFeatures: [...(style.fontFeatures ?? []).filter((feature) => feature !== value), ...(checked ? [value] : [])] })} />)}
      </div>
    </Overridable>
  </div>;
}
