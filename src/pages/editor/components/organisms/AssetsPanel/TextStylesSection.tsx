import { useState } from "react";

import { AssetHeader } from "@/pages/editor/components/organisms/AssetsPanel/AssetHeader.tsx";
import { fontFamilyLabel } from "@/pages/editor/fontFamilyLabel.ts";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import type { SharedTextStylePatch } from "@/document/commands/index.ts";
import { VariableBinding } from "@/pages/editor/components/molecules/VariableBinding";
import { AssetRow, rowMenuEntries } from "@/pages/editor/components/molecules/AssetRow";
import { fontFamilyOptions, WEIGHT_OPTIONS } from "@/pages/editor/components/molecules/TextStyleEditor";
import type { SharedTextStyle, Variable } from "@/document/types";

export interface TextStylesSectionProps {
  textStyles: readonly SharedTextStyle[];
  variables: readonly Variable[];
  /** 書体の候補（組み込みと埋め込んだフォント）。 */
  fontFamilies: readonly string[];
  /** 追加・複製は、作った文字スタイルの ID を返す。作れなければ null。 */
  onCreate(): string | null;
  onDuplicate(id: string): string | null;
  onRemove(id: string): void;
  onChange(id: string, patch: SharedTextStylePatch): void;
}

// 文字スタイルの節。書体・太さ・サイズ・行高・字間をまとめて編集し、書体と太さ、サイズは変数も参照できる。
export function TextStylesSection({ textStyles, variables, fontFamilies, onCreate, onDuplicate, onRemove, onChange }: TextStylesSectionProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 作った文字スタイルをすぐ編集できるよう、その行を選ぶ。
  const selectCreated = (id: string | null) => { if (id) setSelectedId(id); };
  return <section className="asset-section" aria-label="文字スタイル">
    <AssetHeader title="文字スタイル" count={textStyles.length} actions={<IconButton icon="plus" label="文字スタイルを追加" onClick={() => selectCreated(onCreate())} />} />
    {textStyles.map((style) => {
      const active = style.id === selectedId;
      return <div key={style.id} className="asset-variable">
        <AssetRow className="text-style-row" name={style.name} active={active} onSelect={() => setSelectedId(active ? null : style.id)}
          rename={{ label: "文字スタイルの名前", onRename: (name) => onChange(style.id, { name }) }}
          menu={(rename) => rowMenuEntries({ rename, duplicate: () => selectCreated(onDuplicate(style.id)), remove: () => onRemove(style.id) })}>
          <span className="asset-row-value">{`${fontFamilyLabel(style.fontFamily)} ${style.fontSize}`}</span>
        </AssetRow>
        {active && <TextStyleFields style={style} variables={variables} fontFamilies={fontFamilies} onChange={(patch) => onChange(style.id, patch)} />}
      </div>;
    })}
  </section>;
}

function TextStyleFields({ style, variables, fontFamilies, onChange }: Pick<TextStylesSectionProps, "variables" | "fontFamilies"> & { style: SharedTextStyle; onChange(patch: SharedTextStylePatch): void }) {
  const font = { type: "font", variables, boundId: style.variableRefs?.font, onBind: (id: string | null) => onChange({ variableRefs: { font: id } }) } as const;
  return <div className="asset-variable-editor">
    <VariableBinding label={OVERRIDE_LABELS["style.fontFamily"]} {...font}>
      <SelectField<string> className="is-wide-label" label={OVERRIDE_LABELS["style.fontFamily"]} value={style.fontFamily} options={fontFamilyOptions(fontFamilies)} onChange={(fontFamily) => onChange({ fontFamily })} />
    </VariableBinding>
    <VariableBinding label={OVERRIDE_LABELS["style.fontWeight"]} {...font}>
      <SelectField className="is-wide-label" label={OVERRIDE_LABELS["style.fontWeight"]} value={String(style.fontWeight)} options={WEIGHT_OPTIONS} onChange={(weight) => onChange({ fontWeight: Number(weight) })} />
    </VariableBinding>
    <VariableBinding label={OVERRIDE_LABELS["style.fontSize"]} type="number" variables={variables} boundId={style.variableRefs?.fontSize} onBind={(id) => onChange({ variableRefs: { fontSize: id } })}>
      <NumberField className="is-wide-label" label={OVERRIDE_LABELS["style.fontSize"]} range={{ above: 0 }} value={style.fontSize} onCommit={(fontSize) => onChange({ fontSize })} />
    </VariableBinding>
    <NumberField className="is-wide-label" label={OVERRIDE_LABELS["style.lineHeight"]} range={{ above: 0 }} value={style.lineHeight} onCommit={(lineHeight) => onChange({ lineHeight })} />
    <NumberField className="is-wide-label" label={OVERRIDE_LABELS["style.letterSpacing"]} value={style.letterSpacing} onCommit={(letterSpacing) => onChange({ letterSpacing })} />
  </div>;
}
