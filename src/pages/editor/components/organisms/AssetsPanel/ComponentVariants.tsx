import { Fragment, useState } from "react";

import type { ComponentDefinition } from "@/document/types";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { numberedName } from "@/document/commands/naming.ts";
import { RenameInput } from "@/pages/editor/components/atoms/RenameInput";
import { sameValue } from "@/document/sameValue.ts";
import type { VariantSelection } from "@/pages/editor/documentStore.ts";
import { allCombinations, findVariant, variantLabel } from "@/document/instances.ts";
import { AssetRow, besidePanel, rowMenuEntries } from "@/pages/editor/components/molecules/AssetRow";
import { Menu, type MenuEntry } from "@/pages/editor/components/molecules/Menu";

export interface ComponentVariantsProps {
  component: ComponentDefinition;
  /** 差分を編集している組み合わせ。 */
  selectedVariant: VariantSelection | null;
  onSelectVariant(componentId: string, values: Record<string, string>): void;
  /** その組み合わせで描いているインスタンスの数。使っている組み合わせは消せない。 */
  variantUsage(componentId: string, values: Record<string, string>): number;
  onAddProperty(componentId: string, name: string, values: string[]): void;
  /** 変えられたら true を返す。 */
  onUpdateProperty(componentId: string, name: string, patch: { name?: string; values?: string[]; renames?: Record<string, string> }): boolean;
  onRemoveProperty(componentId: string, name: string): void;
  onAddVariant(componentId: string, values: Record<string, string>): void;
  onRemoveVariant(componentId: string, values: Record<string, string>): void;
}

// 組み合わせの行の「⋯」メニュー。使っているインスタンスがある組み合わせと最後の組み合わせは消せないので、数を添えて押せなくする。
/** @internal */
export function variantMenuEntries(usage: number, variantCount: number, remove: () => void): MenuEntry[] {
  return [{ type: "item", label: "削除", disabled: usage > 0 || variantCount === 1, detail: usage > 0 ? `${usage} 箇所で使用` : undefined, onSelect: remove }];
}

// 選んだコンポーネントの行の下に「属性」と「組み合わせ」を並べる。見出しの「＋」で足し、行の「⋯」で名前の変更と削除を行う。
// 属性の行を選ぶと値を札で並べ、組み合わせの行を選ぶと右のプロパティでその組み合わせの差分を編集する。
export function ComponentVariants({ component, selectedVariant, onSelectVariant, variantUsage, onAddProperty, onUpdateProperty, onRemoveProperty,
  onAddVariant, onRemoveVariant }: ComponentVariantsProps) {
  const [openProperty, setOpenProperty] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState<{ property: string; value: string } | null>(null);
  const properties = component.properties ?? [];
  const variants = component.variants ?? [];
  const missing = allCombinations(properties).filter((values) => !findVariant(variants, values));
  return <>
    <div className="asset-row variant-subheader">
      <span className="asset-row-name">属性</span>
      <IconButton size="small" icon="plus" label="属性を追加" onClick={() => onAddProperty(component.id, numberedName("属性", properties.map((property) => property.name)), ["値 1"])} />
    </div>
    {properties.map((property) => {
      const open = openProperty === property.name;
      return <Fragment key={property.name}>
        <AssetRow className="property-row" name={property.name} active={open} showsActions onSelect={() => setOpenProperty(open ? null : property.name)}
          rename={{ label: "属性名", onRename: (name) => { if (onUpdateProperty(component.id, property.name, { name }) && open) setOpenProperty(name); } }}
          menu={(rename) => rowMenuEntries({ rename, remove: () => onRemoveProperty(component.id, property.name) })}>
          <span className="asset-row-value property-values">{property.values.join(" · ")}</span>
        </AssetRow>
        {open && <div className="property-value-chips">
          {property.values.map((value) => renamingValue?.property === property.name && renamingValue.value === value
            ? <RenameInput key={value} value={value} label="値の名前" onDone={(name) => {
              setRenamingValue(null);
              if (name !== null) onUpdateProperty(component.id, property.name, { renames: { [value]: name } });
            }} />
            : <button key={value} type="button" className="value-chip" onClick={() => setRenamingValue({ property: property.name, value })}>{value}</button>)}
          <IconButton size="small" icon="plus" label={`${property.name}に値を追加`}
            onClick={() => onUpdateProperty(component.id, property.name, { values: [...property.values, numberedName("値", property.values)] })} />
        </div>}
      </Fragment>;
    })}
    {variants.length > 0 && <>
      <div className="asset-row variant-subheader">
        <span className="asset-row-name">組み合わせ</span>
        <Menu label="組み合わせを追加" fixedTo={besidePanel} entries={missing.map((values) => ({ type: "item" as const, label: variantLabel(properties, values), onSelect: () => onAddVariant(component.id, values) }))}
          trigger={(trigger) => <IconButton size="small" {...trigger} icon="plus" label="組み合わせを追加" disabled={missing.length === 0} />} />
      </div>
      {variants.map((variant, index) => {
        const selected = selectedVariant?.componentId === component.id && sameValue(selectedVariant.values, variant.values);
        const usage = variantUsage(component.id, variant.values);
        const name = variantLabel(properties, variant.values);
        return <AssetRow key={name} className="variant-row" name={name} active={selected} showsActions onSelect={() => onSelectVariant(component.id, variant.values)}
          menu={() => variantMenuEntries(usage, variants.length, () => onRemoveVariant(component.id, variant.values))}>
          {index === 0 && <span className="asset-tag">既定</span>}
        </AssetRow>;
      })}
    </>}
  </>;
}
