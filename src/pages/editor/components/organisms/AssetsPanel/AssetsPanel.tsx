import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";

import { embeddedFontCssName } from "@/document/fonts.ts";
import { Field } from "@/pages/editor/components/atoms/Field";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import { variableValueLabel } from "@/pages/editor/components/molecules/VariableBinding";
import { alphaByte, rgbColor, withAlphaByte, withRgbColor } from "@/document/color.ts";
import type { ComponentDefinition, DocumentNode, EmbeddedFont, PaletteColor, SpacingToken, Variable, VariableType } from "@/document/types";
import { fontFamilyOptions, WEIGHT_OPTIONS } from "@/pages/editor/components/molecules/TextStyleEditor";
import { Menu, type MenuEntry } from "@/pages/editor/components/molecules/Menu";

export type AssetsPanelProps = {
  components: ComponentDefinition[];
  // インスタンスを選んでいるときの参照元。行を強調し、操作を出す。
  highlightedComponentId?: string | null;
  onPlaceInstance(componentId: string): void;
  onRenameComponent(componentId: string, name: string): void;
  onDuplicateComponent(componentId: string): void;
  onRemoveComponent(componentId: string): void;
  /** 定義の中のフレームに slot の印を付け外しする。 */
  onSetComponentSlot?(componentId: string, nodeId: string, slot: boolean): void;
  /** 属性と組み合わせの編集。 */
  onAddComponentProperty?(componentId: string, name: string, values: string[]): void;
  onUpdateComponentProperty?(componentId: string, name: string, patch: { name?: string; values?: string[]; renames?: Record<string, string> }): void;
  onRemoveComponentProperty?(componentId: string, name: string): void;
  onAddComponentVariant?(componentId: string, values: Record<string, string>): void;
  onRemoveComponentVariant?(componentId: string, values: Record<string, string>): void;
  /** 差分を編集している組み合わせ。 */
  selectedVariant?: { componentId: string; values: Record<string, string> } | null;
  onSelectVariant?(componentId: string, values: Record<string, string>): void;
  /** その組み合わせで描いているインスタンスの数。使っている組み合わせは消せない。 */
  variantUsage?(componentId: string, values: Record<string, string>): number;
  palette: readonly PaletteColor[];
  onCreatePalette(): void;
  onImportPalette(): void;
  onRenamePalette(id: string, name: string): void;
  onRecolorPalette(id: string, color: string): void;
  onDuplicatePalette(id: string): void;
  onDeletePalette(id: string): void;
  /** 文書のテーマ名。最初のテーマが既定。 */
  themes?: readonly string[];
  onCreateTheme?(): void;
  onRenameTheme?(from: string, to: string): void;
  onRemoveTheme?(theme: string): void;
  /** 既定以外のテーマの色の値。null で外し、既定のテーマの値を使う。 */
  onSetPaletteThemeColor?(id: string, theme: string, color: string | null): void;
  /** 数値とフォントの変数。 */
  variables?: readonly Variable[];
  /** フォントの変数の書体の候補（組み込みと埋め込んだフォント）。 */
  fontFamilies?: readonly string[];
  onCreateVariable?(type: VariableType): void;
  onRenameVariable?(id: string, name: string): void;
  onDuplicateVariable?(id: string): void;
  onRemoveVariable?(id: string): void;
  onSetNumberVariable?(id: string, value: number): void;
  /** 数値の変数の既定以外のテーマの値。null で外す。 */
  onSetNumberVariableTheme?(id: string, theme: string, value: number | null): void;
  onSetFontVariable?(id: string, patch: { family?: string; weight?: number }): void;
  /** 埋め込んだフォントファイル。 */
  fonts?: readonly EmbeddedFont[];
  /** 読み込めなかったフォントファイルの ID。 */
  failedFontIds?: readonly string[];
  /** そのファミリを使っているテキストとフォントの変数の数。ファミリの最後のファイルを外せるかに使う。 */
  fontUsage?(family: string): number;
  onImportFonts?(files: File[]): void;
  onRemoveFont?(id: string): void;
  spacing: readonly SpacingToken[];
  // 余白ごとの参照数。削除したときに px 値で固定される箇所の数として示す。
  spacingUsages: Record<string, number>;
  onCreateSpacing(name: string, value: number): void;
  onRenameSpacing(id: string, name: string): void;
  onSetSpacing(id: string, value: number): void;
  onRemoveSpacing(id: string): void;
};

// 節の見出し。名前の直後に件数を置き、追加などの操作を右端にそろえる。
export function AssetHeader({ title, count, actions }: { title: string; count: number; actions?: ReactNode }) {
  return <div className="asset-header">
    <h2 className="asset-header-title">{title}<span className="asset-header-count">{count}</span></h2>
    {actions ? <div className="asset-header-actions">{actions}</div> : null}
  </div>;
}

// 行の「⋯」メニューは、パネルの中の節を隠さないようパネルの右隣（8px 外）に、開いたボタンの高さで開く。
export function besidePanel(opener: HTMLElement): { top: number; left: number } {
  const panel = opener.closest("aside")?.getBoundingClientRect() ?? opener.getBoundingClientRect();
  return { top: opener.getBoundingClientRect().top, left: panel.right + 8 };
}

// コンポーネントの行の「⋯」メニュー。
export function componentMenuEntries(actions: { place(): void; rename(): void; duplicate(): void; remove(): void }): MenuEntry[] {
  return [
    { type: "item", label: "キャンバスに配置", onSelect: actions.place },
    { type: "item", label: "名前を変更", onSelect: actions.rename },
    { type: "item", label: "複製", onSelect: actions.duplicate },
    { type: "separator" },
    { type: "item", label: "削除", onSelect: actions.remove },
  ];
}

// 左パネルのアセット。文書全体で共有する定義を、コンポーネント、テーマ、色、余白の順に並べる。
export function AssetsPanel(props: AssetsPanelProps) {
  // ttf・otf のファイルをパネルへドロップすると、フォントファイルとして取り込む。
  return <aside className="sidebar assets" aria-label="アセット"
    onDragOver={(event) => { if (props.onImportFonts && event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
    onDrop={(event) => {
      const files = fontFilesOf(event.dataTransfer.files);
      if (!props.onImportFonts || files.length === 0) return;
      event.preventDefault();
      props.onImportFonts(files);
    }}>
    <ComponentsSection {...props} />
    <ThemesSection {...props} />
    <ColorsSection {...props} />
    <SpacingSection {...props} />
    <VariablesSection {...props} type="number" />
    <VariablesSection {...props} type="font" />
    <FontFilesSection {...props} />
  </aside>;
}

/** 定義の中のフレーム（ルートを除く）を、深さとともに木の順に並べる。 */
export function definitionFrames(node: DocumentNode, depth = 0): { node: Extract<DocumentNode, { type: "frame" }>; depth: number }[] {
  if (node.type !== "frame") return [];
  return [...(depth > 0 ? [{ node, depth }] : []), ...node.children.flatMap((child) => definitionFrames(child, depth + 1))];
}

function ComponentsSection(props: AssetsPanelProps) {
  const { components, highlightedComponentId, onPlaceInstance, onRenameComponent, onDuplicateComponent, onRemoveComponent, onSetComponentSlot } = props;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const highlightedRef = useRef<HTMLDivElement | null>(null);
  const activeId = highlightedComponentId ?? props.selectedVariant?.componentId ?? selectedId;

  useEffect(() => {
    if (highlightedComponentId) highlightedRef.current?.scrollIntoView({ block: "nearest" });
  }, [highlightedComponentId]);

  return <section className="asset-section" aria-label="コンポーネント">
    <AssetHeader title="コンポーネント" count={components.length} />
    {components.map((component) => {
      const active = component.id === activeId;
      return <Fragment key={component.id}><div ref={component.id === highlightedComponentId ? highlightedRef : undefined}
        className={`asset-row component-row${active ? " is-active" : ""}`}>
        <Icon name="component" />
        {renamingId === component.id
          ? <RenameInput value={component.name} label="コンポーネント名"
            onDone={(name) => { setRenamingId(null); if (name !== null && name.trim() && name !== component.name) onRenameComponent(component.id, name); }} />
          : <button type="button" className="asset-row-name" aria-pressed={active} onClick={() => setSelectedId(component.id)}
            onDoubleClick={() => setRenamingId(component.id)}>{component.name}</button>}
        {active ? <div className="asset-row-actions">
          <IconButton icon="plus" label={`${component.name}をキャンバスに配置`} onClick={() => onPlaceInstance(component.id)} />
          <Menu label={`${component.name}の操作`} entries={componentMenuEntries({
            place: () => onPlaceInstance(component.id), rename: () => setRenamingId(component.id),
            duplicate: () => onDuplicateComponent(component.id), remove: () => onRemoveComponent(component.id),
          })} fixedTo={besidePanel} trigger={(trigger) => <IconButton {...trigger} icon="more" label={`${component.name}の操作`} />} />
        </div> : null}
      </div>
      {/* 選んだコンポーネントの行の下に定義の中のフレームを並べ、右端の切り換えで slot の印を付け外しする。 */}
      {active && onSetComponentSlot && definitionFrames(component.node).map(({ node, depth }) => <div key={node.id} className="asset-row definition-frame-row" style={{ paddingLeft: 8 + depth * 16 }}>
        <Icon name={node.slot ? "slot" : "frame"} />
        <span className="asset-row-name">{node.name}</span>
        <IconButton icon="slot" label={`${node.name}を slot にする`} pressed={node.slot === true} onClick={() => onSetComponentSlot(component.id, node.id, !node.slot)} />
      </div>)}
      {active && props.onAddComponentProperty && <ComponentVariants {...props} component={component} />}
      </Fragment>;
    })}
  </section>;
}

/** 属性の値の組み合わせをすべて並べる（属性の並びの順）。 */
export function allCombinations(properties: readonly { name: string; values: readonly string[] }[]): Record<string, string>[] {
  return properties.reduce<Record<string, string>[]>((combinations, property) =>
    combinations.flatMap((combination) => property.values.map((value) => ({ ...combination, [property.name]: value }))), [{}]);
}

function nextName(prefix: string, used: readonly string[]): string {
  let number = 1;
  while (used.includes(`${prefix} ${number}`)) number += 1;
  return `${prefix} ${number}`;
}

const sameValues = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([key, value]) => b[key] === value);

// 組み合わせの行の「⋯」メニュー。使っているインスタンスがある組み合わせと最後の組み合わせは消せないので、数を添えて押せなくする。
export function variantMenuEntries(usage: number, variantCount: number, remove: () => void): MenuEntry[] {
  return [{ type: "item", label: "削除", disabled: usage > 0 || variantCount === 1, detail: usage > 0 ? `${usage} 箇所で使用` : undefined, onSelect: remove }];
}

// 選んだコンポーネントの行の下に「属性」と「組み合わせ」を並べる。見出しの「＋」で足し、行の「⋯」で名前の変更と削除を行う。
// 属性の行を選ぶと値を札で並べ、組み合わせの行を選ぶと右のプロパティでその組み合わせの差分を編集する。
function ComponentVariants({ component, selectedVariant, onSelectVariant, variantUsage, onAddComponentProperty, onUpdateComponentProperty, onRemoveComponentProperty,
  onAddComponentVariant, onRemoveComponentVariant }: AssetsPanelProps & { component: ComponentDefinition }) {
  const [openProperty, setOpenProperty] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ property: string; value?: string } | null>(null);
  const properties = component.properties ?? [];
  const variants = component.variants ?? [];
  const missing = allCombinations(properties).filter((values) => !variants.some((variant) => sameValues(variant.values, values)));
  const label = (values: Record<string, string>) => properties.map((property) => values[property.name]).join(" / ");
  return <>
    <div className="asset-row variant-subheader">
      <span className="asset-row-name">属性</span>
      <IconButton icon="plus" label="属性を追加" onClick={() => onAddComponentProperty?.(component.id, nextName("属性", properties.map((property) => property.name)), ["値 1"])} />
    </div>
    {properties.map((property) => {
      const open = openProperty === property.name;
      return <Fragment key={property.name}>
        <div className={`asset-row property-row${open ? " is-active" : ""}`}>
          {renaming?.property === property.name && renaming.value === undefined
            ? <RenameInput value={property.name} label="属性名" onDone={(name) => {
              setRenaming(null);
              if (name !== null && name.trim() && name.trim() !== property.name) { onUpdateComponentProperty?.(component.id, property.name, { name: name.trim() }); if (open) setOpenProperty(name.trim()); }
            }} />
            : <button type="button" className="asset-row-name" aria-pressed={open} onClick={() => setOpenProperty(open ? null : property.name)}
              onDoubleClick={() => setRenaming({ property: property.name })}>{property.name}</button>}
          <span className="asset-row-value property-values">{property.values.join(" · ")}</span>
          <Menu label={`${property.name}の操作`} fixedTo={besidePanel} entries={[
            { type: "item", label: "名前を変更", onSelect: () => setRenaming({ property: property.name }) },
            { type: "separator" },
            { type: "item", label: "削除", onSelect: () => onRemoveComponentProperty?.(component.id, property.name) },
          ]} trigger={(trigger) => <IconButton {...trigger} icon="more" label={`${property.name}の操作`} />} />
        </div>
        {open && <div className="property-value-chips">
          {property.values.map((value) => renaming?.property === property.name && renaming.value === value
            ? <RenameInput key={value} value={value} label="値の名前" onDone={(name) => {
              setRenaming(null);
              if (name !== null && name.trim() && name.trim() !== value) onUpdateComponentProperty?.(component.id, property.name, { renames: { [value]: name.trim() } });
            }} />
            : <button key={value} type="button" className="value-chip" onClick={() => setRenaming({ property: property.name, value })}>{value}</button>)}
          <IconButton icon="plus" label={`${property.name}に値を追加`}
            onClick={() => onUpdateComponentProperty?.(component.id, property.name, { values: [...property.values, nextName("値", property.values)] })} />
        </div>}
      </Fragment>;
    })}
    {variants.length > 0 && <>
      <div className="asset-row variant-subheader">
        <span className="asset-row-name">組み合わせ</span>
        <Menu label="組み合わせを追加" fixedTo={besidePanel} entries={missing.map((values) => ({ type: "item" as const, label: label(values), onSelect: () => onAddComponentVariant?.(component.id, values) }))}
          trigger={(trigger) => <IconButton {...trigger} icon="plus" label="組み合わせを追加" disabled={missing.length === 0} />} />
      </div>
      {variants.map((variant, index) => {
        const selected = selectedVariant?.componentId === component.id && sameValues(selectedVariant.values, variant.values);
        const usage = variantUsage?.(component.id, variant.values) ?? 0;
        const name = label(variant.values);
        return <div key={name} className={`asset-row variant-row${selected ? " is-active" : ""}`}>
          <button type="button" className="asset-row-name" aria-pressed={selected} onClick={() => onSelectVariant?.(component.id, variant.values)}>{name}</button>
          {index === 0 && <span className="asset-tag">既定</span>}
          <Menu label={`${name}の操作`} fixedTo={besidePanel} entries={variantMenuEntries(usage, variants.length, () => onRemoveComponentVariant?.(component.id, variant.values))} trigger={(trigger) => <IconButton {...trigger} icon="more" label={`${name}の操作`} />} />
        </div>;
      })}
    </>}
  </>;
}

// 行の中で名前を変える入力。Enter か blur で確定し、Esc で取り消す（onDone に null を渡す）。
export function RenameInput({ value, label, onDone }: { value: string; label: string; onDone(name: string | null): void }) {
  const [draft, setDraft] = useState(value);
  const done = useRef(false);
  const finish = (name: string | null) => { if (done.current) return; done.current = true; onDone(name); };
  return <input className="asset-rename" value={draft} aria-label={label} spellCheck={false} autoFocus
    onFocus={(event) => event.currentTarget.select()}
    onChange={(event) => setDraft(event.currentTarget.value)}
    onBlur={() => finish(draft)}
    onKeyDown={(event) => {
      if (event.key === "Enter") finish(draft);
      if (event.key === "Escape") { event.preventDefault(); finish(null); }
    }} />;
}

// 色の行の「⋯」メニュー。
export function colorMenuEntries(actions: { rename(): void; duplicate(): void; remove(): void }): MenuEntry[] {
  return [
    { type: "item", label: "名前を変更", onSelect: actions.rename },
    { type: "item", label: "複製", onSelect: actions.duplicate },
    { type: "separator" },
    { type: "item", label: "削除", onSelect: actions.remove },
  ];
}

// テーマの行の「⋯」メニュー。
export function themeMenuEntries(actions: { rename(): void; remove(): void }): MenuEntry[] {
  return [
    { type: "item", label: "名前を変更", onSelect: actions.rename },
    { type: "separator" },
    { type: "item", label: "削除", onSelect: actions.remove },
  ];
}

// テーマの節。名前を並べ、既定（最初）のテーマに札を付ける。テーマを持たない文書では見出しと「＋」だけを出す。
function ThemesSection({ themes = [], onCreateTheme, onRenameTheme, onRemoveTheme }: AssetsPanelProps) {
  const [renaming, setRenaming] = useState<string | null>(null);
  return <section className="asset-section" aria-label="テーマ">
    <AssetHeader title="テーマ" count={themes.length} actions={<IconButton icon="plus" label="テーマを追加" onClick={() => onCreateTheme?.()} />} />
    {themes.map((theme, index) => <div key={theme} className="asset-row theme-row">
      {renaming === theme
        ? <RenameInput value={theme} label="テーマの名前"
          onDone={(name) => { setRenaming(null); if (name !== null && name.trim() && name.trim() !== theme) onRenameTheme?.(theme, name.trim()); }} />
        : <span className="asset-row-name" onDoubleClick={() => setRenaming(theme)}>{theme}</span>}
      {index === 0 && <span className="asset-tag">既定</span>}
      <Menu label={`${theme}の操作`} fixedTo={besidePanel} entries={themeMenuEntries({ rename: () => setRenaming(theme), remove: () => onRemoveTheme?.(theme) })}
        trigger={(trigger) => <IconButton {...trigger} icon="more" label={`${theme}の操作`} />} />
    </div>)}
  </section>;
}

/** テーマごとの色の値。既定のテーマと、値を持たないテーマでは色そのものの値を使う。 */
export function themeColorValue(color: PaletteColor, theme: string, themes: readonly string[]): string {
  return theme === themes[0] ? color.color : color.themes?.[theme] ?? color.color;
}

// HEX 欄の入力を色に当てる。# の有無を問わず6桁の16進数だけを受け付け、アルファは元の色のまま残す。
export function parseHexInput(color: string, input: string): string | null {
  const hex = input.trim().replace(/^#/, "");
  return /^[0-9a-f]{6}$/i.test(hex) ? withRgbColor(color, `#${hex.toLowerCase()}`) : null;
}

// アルファ欄の入力を色に当てる。0〜255 の整数だけを受け付ける。
export function parseAlphaInput(color: string, input: string): string | null {
  const raw = input.trim();
  const value = Number(raw);
  return /^\d+$/.test(raw) && value <= 255 ? withAlphaByte(color, value) : null;
}

function ColorsSection({ palette, onCreatePalette, onImportPalette, onRenamePalette, onRecolorPalette, onDuplicatePalette, onDeletePalette, themes = [], onSetPaletteThemeColor }: AssetsPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  // 選んだ色の行で編集しているテーマ。テーマがなくなったら既定に戻す。
  const [editingTheme, setEditingTheme] = useState<string | null>(null);
  const theme = editingTheme !== null && themes.includes(editingTheme) ? editingTheme : themes[0];
  return <section className="asset-section" aria-label="色">
    <AssetHeader title="色" count={palette.length} actions={<>
      <IconButton icon="import" label="色を取り込む" onClick={onImportPalette} />
      <IconButton icon="plus" label="色を追加" onClick={onCreatePalette} />
    </>} />
    {palette.map((color) => {
      const active = color.id === selectedId;
      // 既定のテーマは色そのもの、ほかのテーマはそのテーマの値を変える。
      const isDefault = theme === undefined || theme === themes[0];
      const value = theme === undefined ? color.color : themeColorValue(color, theme, themes);
      const ownValue = !isDefault && theme !== undefined && color.themes?.[theme] !== undefined;
      const recolor = (next: string | null) => {
        if (!next || next === value) return;
        if (isDefault) onRecolorPalette(color.id, next);
        else onSetPaletteThemeColor?.(color.id, theme!, next);
      };
      return <div key={color.id} className="asset-color">
        <div className={`asset-row color-row${active ? " is-active" : ""}`}>
          {themes.length > 0
            ? <span className="asset-swatches" aria-hidden="true">{themes.map((item) =>
              <span key={item} className="asset-swatch" style={{ background: themeColorValue(color, item, themes) }} />)}</span>
            : <span className="asset-swatch" style={{ background: color.color }} aria-hidden="true" />}
          {renamingId === color.id
            ? <RenameInput value={color.name} label="色の名前"
              onDone={(name) => { setRenamingId(null); if (name !== null && name.trim() && name !== color.name) onRenamePalette(color.id, name.trim()); }} />
            : <button type="button" className="asset-row-name" aria-pressed={active}
              onClick={() => setSelectedId(active ? null : color.id)} onDoubleClick={() => setRenamingId(color.id)}>{color.name}</button>}
          <span className="asset-row-value">{rgbColor(color.color).toUpperCase()}</span>
          {active ? <div className="asset-row-actions">
            <Menu label={`${color.name}の操作`} fixedTo={besidePanel} entries={colorMenuEntries({
              rename: () => setRenamingId(color.id), duplicate: () => onDuplicatePalette(color.id), remove: () => onDeletePalette(color.id),
            })} trigger={(trigger) => <IconButton {...trigger} icon="more" label={`${color.name}の操作`} />} />
          </div> : null}
        </div>
        {active ? <div className="asset-color-editing">
          {themes.length > 0 && theme !== undefined && <Segmented<string> label="編集するテーマ" value={theme}
            options={themes.map((item) => ({ value: item, label: item }))} onChange={setEditingTheme} />}
          <div className="asset-color-editor">
            <Field key={`hex:${theme}:${value}`} label="HEX" className="asset-color-hex" value={rgbColor(value).slice(1).toUpperCase()}
              onCommit={(input) => recolor(parseHexInput(value, input))} />
            <Field key={`alpha:${theme}:${value}`} label="A" className="asset-color-alpha" inputMode="numeric" value={String(alphaByte(value))}
              onCommit={(input) => recolor(parseAlphaInput(value, input))} />
            {ownValue && <IconButton icon="reset" label={`${theme}の値を外す`} onClick={() => onSetPaletteThemeColor?.(color.id, theme!, null)} />}
          </div>
        </div> : null}
      </div>;
    })}
  </section>;
}

// 追加する余白の名前。「余白 1」から順に、使われていない番号を選ぶ。
export function nextSpacingName(tokens: readonly SpacingToken[]): string {
  const names = new Set(tokens.map((token) => token.name));
  let number = 1;
  while (names.has(`余白 ${number}`)) number++;
  return `余白 ${number}`;
}

// px 欄の入力。0 以上の有限の数だけを受け付ける。
export function parseSpacingInput(input: string): number | null {
  const raw = input.trim();
  const value = Number(raw);
  return raw !== "" && Number.isFinite(value) && value >= 0 ? value : null;
}

// 余白の行の「⋯」メニュー。参照されている余白を削除すると、参照先は削除前の px 値で固定される。
export function spacingMenuEntries(actions: { rename(): void; remove(): void }): MenuEntry[] {
  return [
    { type: "item", label: "名前を変更", onSelect: actions.rename },
    { type: "separator" },
    { type: "item", label: "削除", onSelect: actions.remove },
  ];
}

function SpacingSection({ spacing, spacingUsages, onCreateSpacing, onRenameSpacing, onSetSpacing, onRemoveSpacing }: AssetsPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [count, setCount] = useState(spacing.length);
  // 追加した余白をすぐ編集できるよう、増えたときは末尾の行を選ぶ。
  if (count !== spacing.length) {
    setCount(spacing.length);
    if (spacing.length > count) setSelectedId(spacing[spacing.length - 1].id);
  }
  return <section className="asset-section" aria-label="余白">
    <AssetHeader title="余白" count={spacing.length}
      actions={<IconButton icon="plus" label="余白を追加" onClick={() => onCreateSpacing(nextSpacingName(spacing), 8)} />} />
    {spacing.map((token) => {
      const active = token.id === selectedId;
      const usage = spacingUsages[token.id] ?? 0;
      return <div key={token.id} className="asset-spacing">
        <div className={`asset-row spacing-row${active ? " is-active" : ""}`}>
          {renamingId === token.id
            ? <RenameInput value={token.name} label="余白の名前"
              onDone={(name) => { setRenamingId(null); if (name !== null && name.trim() && name.trim() !== token.name) onRenameSpacing(token.id, name.trim()); }} />
            : <button type="button" className="asset-row-name" aria-pressed={active}
              onClick={() => setSelectedId(active ? null : token.id)} onDoubleClick={() => setRenamingId(token.id)}>{token.name}</button>}
          <span className="asset-row-value">{token.value}</span>
          {active ? <div className="asset-row-actions">
            <Menu label={`${token.name}の操作`} fixedTo={besidePanel} entries={spacingMenuEntries({
              rename: () => setRenamingId(token.id), remove: () => onRemoveSpacing(token.id),
            })} trigger={(trigger) => <IconButton {...trigger} icon="more" label={`${token.name}の操作`} />} />
          </div> : null}
        </div>
        {active ? <div className="asset-spacing-editor">
          <Field label="px" inputMode="decimal" value={String(token.value)} onCommit={(value) => {
            const next = parseSpacingInput(value);
            if (next !== null && next !== token.value) onSetSpacing(token.id, next);
          }} />
          <span className="asset-spacing-usage">{usage} 箇所で使用</span>
        </div> : null}
      </div>;
    })}
  </section>;
}

// 変数の行の「⋯」メニュー。
export function variableMenuEntriesOf(actions: { rename(): void; duplicate(): void; remove(): void }): MenuEntry[] {
  return [
    { type: "item", label: "名前を変更", onSelect: actions.rename },
    { type: "item", label: "複製", onSelect: actions.duplicate },
    { type: "separator" },
    { type: "item", label: "削除", onSelect: actions.remove },
  ];
}

/** テーマごとの数値の変数の値。既定のテーマと、値を持たないテーマでは `value` を使う。 */
export function themeNumberValue(variable: Extract<Variable, { type: "number" }>, theme: string | undefined, themes: readonly string[]): number {
  return theme === undefined || theme === themes[0] ? variable.value : variable.themes?.[theme] ?? variable.value;
}

const VARIABLE_SECTIONS: Record<VariableType, { title: string; add: string; className: string }> = {
  number: { title: "数値", add: "数値の変数を追加", className: "number-row" },
  font: { title: "フォント", add: "フォントの変数を追加", className: "font-row" },
};

// 数値とフォントの変数の節。余白の節と分けて置く。数値はテーマを持つ文書ではテーマを切り換えて値を編集し、フォントは書体と太さを選ぶ。
function VariablesSection({ type, variables = [], themes = [], fontFamilies = [], onCreateVariable, onRenameVariable, onDuplicateVariable, onRemoveVariable,
  onSetNumberVariable, onSetNumberVariableTheme, onSetFontVariable }: AssetsPanelProps & { type: VariableType }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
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
    <AssetHeader title={section.title} count={items.length} actions={<IconButton icon="plus" label={section.add} onClick={() => onCreateVariable?.(type)} />} />
    {items.map((variable) => {
      const active = variable.id === selectedId;
      return <div key={variable.id} className="asset-variable">
        <div className={`asset-row ${section.className}${active ? " is-active" : ""}`}>
          {renamingId === variable.id
            ? <RenameInput value={variable.name} label="変数の名前"
              onDone={(name) => { setRenamingId(null); if (name !== null && name.trim() && name.trim() !== variable.name) onRenameVariable?.(variable.id, name.trim()); }} />
            : <button type="button" className="asset-row-name" aria-pressed={active}
              onClick={() => setSelectedId(active ? null : variable.id)} onDoubleClick={() => setRenamingId(variable.id)}>{variable.name}</button>}
          <span className="asset-row-value">{variableValueLabel(variable)}</span>
          {active ? <div className="asset-row-actions">
            <Menu label={`${variable.name}の操作`} fixedTo={besidePanel} entries={variableMenuEntriesOf({
              rename: () => setRenamingId(variable.id), duplicate: () => onDuplicateVariable?.(variable.id), remove: () => onRemoveVariable?.(variable.id),
            })} trigger={(trigger) => <IconButton {...trigger} icon="more" label={`${variable.name}の操作`} />} />
          </div> : null}
        </div>
        {active && variable.type === "number" ? <NumberVariableEditor variable={variable} themes={themes} theme={theme} onTheme={setEditingTheme}
          onValue={(value) => onSetNumberVariable?.(variable.id, value)} onThemeValue={(name, value) => onSetNumberVariableTheme?.(variable.id, name, value)} /> : null}
        {active && variable.type === "font" ? <div className="asset-variable-editor">
          <SelectField<string> className="is-wide-label" label="書体" value={variable.family} options={fontFamilyOptions(fontFamilies)}
            onChange={(family) => onSetFontVariable?.(variable.id, { family })} />
          <SelectField className="is-wide-label" label="太さ" value={String(variable.weight)} options={WEIGHT_OPTIONS}
            onChange={(weight) => onSetFontVariable?.(variable.id, { weight: Number(weight) })} />
        </div> : null}
      </div>;
    })}
  </section>;
}

function NumberVariableEditor({ variable, themes, theme, onTheme, onValue, onThemeValue }: {
  variable: Extract<Variable, { type: "number" }>; themes: readonly string[]; theme: string | undefined; onTheme(theme: string): void;
  onValue(value: number): void; onThemeValue(theme: string, value: number | null): void;
}) {
  const isDefault = theme === undefined || theme === themes[0];
  const value = themeNumberValue(variable, theme, themes);
  const own = !isDefault && theme !== undefined && variable.themes?.[theme] !== undefined;
  return <div className="asset-variable-editor">
    {themes.length > 0 && theme !== undefined && <Segmented<string> label="編集するテーマ" value={theme} options={themes.map((item) => ({ value: item, label: item }))} onChange={onTheme} />}
    <div className="asset-variable-value">
      <Field key={`${theme}:${value}`} label="値" className="is-wide-label" inputMode="decimal" value={String(value)} onCommit={(input) => {
        const next = parseSpacingInput(input);
        if (next === null || next === value) return;
        if (isDefault) onValue(next);
        else onThemeValue(theme!, next);
      }} />
      {own && <IconButton icon="reset" label={`${theme}の値を外す`} onClick={() => onThemeValue(theme!, null)} />}
    </div>
  </div>;
}

/** ドロップや選んだファイルのうち、ttf・otf のもの。 */
export function fontFilesOf(files: FileList | readonly File[]): File[] {
  return [...files].filter((file) => /\.(ttf|otf)$/i.test(file.name));
}

const WEIGHT_NAMES: Record<number, string> = { 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" };

/** ファイルの行の名前。太さの名前と値（可変フォントは範囲）、斜体なら Italic を添える。 */
export function fontFileLabel(font: Pick<EmbeddedFont, "style" | "weight">): string {
  const [min, max] = font.weight;
  const italic = font.style === "italic" ? "Italic" : "";
  if (min !== max) return [`${min}–${max}`, italic].filter(Boolean).join(" ");
  return [WEIGHT_NAMES[min] ?? "", italic, String(min)].filter(Boolean).join(" ");
}

/** data URI のフォントデータの大きさ（バイトを KB・MB で）。 */
export function fontFileSize(source: string): string {
  const base64 = source.slice(source.indexOf(",") + 1);
  const bytes = Math.floor(base64.length * 3 / 4) - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** フォントファイルをファミリごとにまとめる（文書の順）。 */
export function fontFamiliesOf(fonts: readonly EmbeddedFont[]): { family: string; files: EmbeddedFont[] }[] {
  const groups: { family: string; files: EmbeddedFont[] }[] = [];
  for (const font of fonts) {
    const group = groups.find((item) => item.family === font.family);
    if (group) group.files.push(font);
    else groups.push({ family: font.family, files: [font] });
  }
  return groups;
}

// フォントファイルの行の「⋯」メニュー。ファミリの最後のファイルを使っているテキストかフォントの変数があるときは外せなくし、使っている数を添える。
export function fontFileMenuEntries(usage: number, actions: { remove(): void }): MenuEntry[] {
  return [{ type: "item", label: "外す", disabled: usage > 0, detail: usage > 0 ? `${usage} 箇所で使用` : undefined, onSelect: actions.remove }];
}

// フォントファイルの節。ファミリごとにまとめ、ファミリの行に名前（そのフォントで）とファイルの数、ファイルの行に太さと大きさを出す。
// 読み込めなかったファイルは警告のアイコンと薄い名前に「読み込み失敗」の札を付ける。見出しの取り込みで ttf・otf を選ぶ。
function FontFilesSection({ fonts = [], failedFontIds = [], fontUsage, onImportFonts, onRemoveFont }: AssetsPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  if (!onImportFonts) return null;
  return <section className="asset-section" aria-label="フォントファイル">
    <AssetHeader title="フォントファイル" count={fonts.length} actions={<IconButton icon="import" label="フォントファイルを取り込む" onClick={() => input.current?.click()} />} />
    <input ref={input} className="image-file-input" type="file" accept=".ttf,.otf,font/ttf,font/otf" multiple tabIndex={-1} aria-label="フォントファイル"
      onChange={(event) => {
        const files = fontFilesOf(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        if (files.length > 0) onImportFonts(files);
      }} />
    {fontFamiliesOf(fonts).map(({ family, files }) => <Fragment key={family}>
      <div className="asset-row font-family-row">
        <span className="asset-row-name font-family-name" style={{ fontFamily: `"${embeddedFontCssName(family)}", sans-serif` }}>{family}</span>
        <span className="asset-row-value">{files.length}</span>
      </div>
      {files.map((font) => {
        const active = font.id === selectedId;
        const failed = failedFontIds.includes(font.id);
        const usage = files.length === 1 ? fontUsage?.(family) ?? 0 : 0;
        return <div key={font.id} className={`asset-row font-file-row${active ? " is-active" : ""}${failed ? " is-failed" : ""}`}>
          {failed && <Icon name="alert" />}
          <button type="button" className="asset-row-name" aria-pressed={active} onClick={() => setSelectedId(active ? null : font.id)}>{fontFileLabel(font)}</button>
          {failed ? <span className="asset-tag">読み込み失敗</span> : <span className="asset-row-value">{fontFileSize(font.source)}</span>}
          {active ? <div className="asset-row-actions">
            <Menu label={`${family} ${fontFileLabel(font)}の操作`} fixedTo={besidePanel} entries={fontFileMenuEntries(usage, { remove: () => onRemoveFont?.(font.id) })}
              trigger={(trigger) => <IconButton {...trigger} icon="more" label={`${family} ${fontFileLabel(font)}の操作`} />} />
          </div> : null}
        </div>;
      })}
    </Fragment>)}
  </section>;
}
