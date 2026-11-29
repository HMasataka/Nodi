import type { TextNode, TextStyle } from "@/document/types";

import { Field } from "@/pages/editor/components/atoms/Field";
import { FontPickerField } from "@/pages/editor/components/molecules/FontPicker";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import { VariableBinding, type VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";

type FontFamily = TextStyle["fontFamily"];
type TextAlign = TextStyle["textAlign"];

const BUILTIN_FAMILIES: readonly { value: FontFamily; label: string }[] = [
  { value: "default", label: "標準" }, { value: "system", label: "システム" }, { value: "serif", label: "セリフ" }, { value: "monospace", label: "等幅" },
];
export const WEIGHT_OPTIONS = [100, 200, 300, 400, 500, 600, 700, 800, 900].map((weight) => ({ value: String(weight), label: String(weight) }));
const WEIGHTS = WEIGHT_OPTIONS;
const ALIGNS: readonly { value: TextAlign; label: string }[] = [{ value: "left", label: "左" }, { value: "center", label: "中央" }, { value: "right", label: "右" }];

const parse = (raw: string) => raw.trim() === "" ? NaN : Number(raw);

// 書体の候補。組み込みの書体のあとに、文書に埋め込んだフォントのファミリ名を並べる。
export function fontFamilyOptions(embedded: readonly string[]): { value: FontFamily; label: string }[] {
  return [...BUILTIN_FAMILIES, ...embedded.map((family) => ({ value: family, label: family }))];
}

// 書体、サイズと太さ、行高と字間、揃えを並べる。値の検証は確定する側に任せる。
// フォントの変数は書体と太さを一組で持つので、書体と太さの欄が同じ変数を指す。
export function TextStyleEditor({ node: { style }, fontFamilies = [], onChange, binding }: { node: TextNode; fontFamilies?: readonly string[]; onChange(style: Partial<TextStyle>): void; binding?: VariableBindings }) {
  const bind = (target: "font" | "fontSize") => binding ? (id: string | null) => binding.onBind(target, id) : undefined;
  const size = <VariableBinding label="サイズ" type="number" variables={binding?.variables} boundId={binding?.refs?.fontSize} onBind={bind("fontSize")}>
    <Field className="is-wider-label" label="サイズ" type="number" min="1" step="any" value={String(style.fontSize)}
      onCommit={(raw) => onChange({ fontSize: parse(raw) })} />
  </VariableBinding>;
  const weight = <VariableBinding label="太さ" type="font" variables={binding?.variables} boundId={binding?.refs?.font} onBind={bind("font")}>
    <SelectField className="is-wide-label" label="太さ" value={String(style.fontWeight)} options={WEIGHTS} onChange={(value) => onChange({ fontWeight: Number(value) })} />
  </VariableBinding>;
  const lineHeight = <Field className="is-wide-label" label="行高" type="number" min="0.1" step="any" value={String(style.lineHeight)}
    onCommit={(raw) => onChange({ lineHeight: parse(raw) })} />;
  const letterSpacing = <Field className="is-wide-label" label="字間" type="number" step="any" value={String(style.letterSpacing)}
    onCommit={(raw) => onChange({ letterSpacing: parse(raw) })} />;
  return <div className="text-style-fields">
    <VariableBinding label="書体" type="font" variables={binding?.variables} boundId={binding?.refs?.font} onBind={bind("font")}>
      <FontPickerField label="書体" value={style.fontFamily} families={fontFamilies} onChange={(fontFamily) => onChange({ fontFamily })} />
    </VariableBinding>
    {/* 変数を参照しているときは、変数の名前が切れないようサイズを1行に置き、太さと行高を組にする。 */}
    {binding?.refs?.fontSize !== undefined || binding?.refs?.font !== undefined ? <>
      {size}
      <div className="field-pair">{weight}{lineHeight}</div>
      {letterSpacing}
    </> : <>
      <div className="field-pair">{size}{weight}</div>
      <div className="field-pair">{lineHeight}{letterSpacing}</div>
    </>}
    <Segmented<TextAlign> label="揃え" value={style.textAlign} options={ALIGNS} onChange={(textAlign) => onChange({ textAlign })} />
  </div>;
}
