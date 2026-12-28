import { useState } from "react";

import { AssetHeader } from "@/pages/editor/components/organisms/AssetsPanel/AssetHeader.tsx";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { numberVariableValue } from "@/document/variables.ts";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import { variableValueLabel } from "@/pages/editor/components/molecules/VariableBinding";
import { AssetRow, rowMenuEntries } from "@/pages/editor/components/molecules/AssetRow";
import { fontFamilyOptions, WEIGHT_OPTIONS } from "@/pages/editor/components/molecules/TextStyleEditor";
import type { NumberVariable, Variable, VariableType } from "@/document/types";

/** 数値とフォントの変数。 */
export interface VariablesSectionProps {
  variables: readonly Variable[];
  themes: readonly string[];
  /** フォントの変数の書体の候補（組み込みと埋め込んだフォント）。 */
  fontFamilies: readonly string[];
  onCreate(type: VariableType): void;
  onRename(id: string, name: string): void;
  onDuplicate(id: string): void;
  onRemove(id: string): void;
  onSetNumber(id: string, value: number): void;
  /** 数値の変数の既定以外のテーマの値。null で外す。 */
  onSetNumberTheme(id: string, theme: string, value: number | null): void;
  onSetFont(id: string, patch: { family?: string; weight?: number }): void;
}

const VARIABLE_SECTIONS: Record<VariableType, { title: string; add: string; className: string }> = {
  number: { title: "数値", add: "数値の変数を追加", className: "number-row" },
  font: { title: "フォント", add: "フォントの変数を追加", className: "font-row" },
};

// 数値とフォントの変数の節。余白の節と分けて置く。数値はテーマを持つ文書ではテーマを切り換えて値を編集し、フォントは書体と太さを選ぶ。
export function VariablesSection({ type, variables, themes, fontFamilies, onCreate, onRename, onDuplicate, onRemove, onSetNumber, onSetNumberTheme, onSetFont }: VariablesSectionProps & { type: VariableType }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingTheme, setEditingTheme] = useState<string | null>(null);
  const items = variables.filter((variable) => variable.type === type);
  const [count, setCount] = useState(items.length);
  // 追加した変数をすぐ編集できるよう、増えたときは末尾の行を選ぶ。
  if (count !== items.length) {
    setCount(items.length);
    if (items.length > count) setSelectedId(items[items.length - 1].id);
  }
  const theme = editingTheme !== null && themes.includes(editingTheme) ? editingTheme : themes[0];
  const section = VARIABLE_SECTIONS[type];
  return <section className="asset-section" aria-label={section.title}>
    <AssetHeader title={section.title} count={items.length} actions={<IconButton icon="plus" label={section.add} onClick={() => onCreate(type)} />} />
    {items.map((variable) => {
      const active = variable.id === selectedId;
      return <div key={variable.id} className="asset-variable">
        <AssetRow className={section.className} name={variable.name} active={active} onSelect={() => setSelectedId(active ? null : variable.id)}
          rename={{ label: "変数の名前", onRename: (name) => onRename(variable.id, name) }}
          menu={(rename) => rowMenuEntries({ rename, duplicate: () => onDuplicate(variable.id), remove: () => onRemove(variable.id) })}>
          <span className="asset-row-value">{variableValueLabel(variable)}</span>
        </AssetRow>
        {active && variable.type === "number" ? <NumberVariableEditor variable={variable} themes={themes} theme={theme} onTheme={setEditingTheme}
          onValue={(value) => onSetNumber(variable.id, value)} onThemeValue={(name, value) => onSetNumberTheme(variable.id, name, value)} /> : null}
        {active && variable.type === "font" ? <div className="asset-variable-editor">
          <SelectField<string> className="is-wide-label" label="書体" value={variable.family} options={fontFamilyOptions(fontFamilies)}
            onChange={(family) => onSetFont(variable.id, { family })} />
          <SelectField className="is-wide-label" label="太さ" value={String(variable.weight)} options={WEIGHT_OPTIONS}
            onChange={(weight) => onSetFont(variable.id, { weight: Number(weight) })} />
        </div> : null}
      </div>;
    })}
  </section>;
}

function NumberVariableEditor({ variable, themes, theme, onTheme, onValue, onThemeValue }: {
  variable: NumberVariable; themes: readonly string[]; theme: string | undefined; onTheme(theme: string): void;
  onValue(value: number): void; onThemeValue(theme: string, value: number | null): void;
}) {
  const isDefault = theme === undefined || theme === themes[0];
  const value = numberVariableValue(variable, theme, themes);
  const own = !isDefault && theme !== undefined && variable.themes?.[theme] !== undefined;
  return <div className="asset-variable-editor">
    {themes.length > 0 && theme !== undefined && <Segmented<string> label="編集するテーマ" value={theme} options={themes.map((item) => ({ value: item, label: item }))} onChange={onTheme} />}
    <div className="asset-variable-value">
      <NumberField key={theme} label="値" className="is-wide-label" type="text" inputMode="decimal" range={{ min: 0 }} value={value}
        onCommit={(next) => { if (isDefault) onValue(next); else onThemeValue(theme!, next); }} />
      {own && <IconButton size="small" icon="reset" label={`${theme}の値を外す`} onClick={() => onThemeValue(theme!, null)} />}
    </div>
  </div>;
}
