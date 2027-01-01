import { useState } from "react";

import { AssetHeader } from "@/pages/editor/components/organisms/AssetsPanel/AssetHeader.tsx";
import { Field } from "@/pages/editor/components/atoms/Field";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import type { PaletteColor } from "@/document/types";
import { readNumber } from "@/pages/editor/numberInput.ts";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { themeColorValue } from "@/document/colorRef.ts";
import { alphaByte, rgbColor, withAlphaByte, withRgbColor } from "@/document/color.ts";
import { AssetRow, rowMenuEntries } from "@/pages/editor/components/molecules/AssetRow";

export interface ColorsSectionProps {
  palette: readonly PaletteColor[];
  themes: readonly string[];
  onCreate(): void;
  onImport(): void;
  onRename(id: string, name: string): void;
  onRecolor(id: string, color: string): void;
  onDuplicate(id: string): void;
  onDelete(id: string): void;
  /** 既定以外のテーマの色の値。null で外し、既定のテーマの値を使う。 */
  onSetThemeColor(id: string, theme: string, color: string | null): void;
}

// HEX 欄の入力を色に当てる。# の有無を問わず6桁の16進数だけを受け付け、アルファは元の色のまま残す。
/** @internal */
export function parseHexInput(color: string, input: string): string | null {
  const hex = input.trim().replace(/^#/, "");
  return /^[0-9a-f]{6}$/i.test(hex) ? withRgbColor(color, `#${hex.toLowerCase()}`) : null;
}

// アルファ欄の入力を色に当てる。0〜255 の整数だけを受け付ける。
/** @internal */
export function parseAlphaInput(color: string, input: string): string | null {
  const alpha = readNumber(input, { min: 0, max: 255, integer: true });
  return alpha === null ? null : withAlphaByte(color, alpha);
}

export function ColorsSection({ palette, themes, onCreate, onImport, onRename, onRecolor, onDuplicate, onDelete, onSetThemeColor }: ColorsSectionProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 選んだ色の行で編集しているテーマ。テーマがなくなったら既定に戻す。
  const [editingTheme, setEditingTheme] = useState<string | null>(null);
  const theme = editingTheme !== null && themes.includes(editingTheme) ? editingTheme : themes[0];
  return <section className="asset-section" aria-label="色">
    <AssetHeader title="色" count={palette.length} actions={<>
      <IconButton icon="import" label="色を取り込む" onClick={onImport} />
      <IconButton icon="plus" label="色を追加" onClick={onCreate} />
    </>} />
    {palette.map((color) => {
      const active = color.id === selectedId;
      // 既定のテーマは色そのもの、ほかのテーマはそのテーマの値を変える。
      const isDefault = theme === undefined || theme === themes[0];
      const value = themeColorValue(color, theme, themes);
      const ownValue = !isDefault && theme !== undefined && color.themes?.[theme] !== undefined;
      const recolor = (next: string | null) => {
        if (!next || next === value) return;
        if (isDefault) onRecolor(color.id, next);
        else onSetThemeColor(color.id, theme!, next);
      };
      return <div key={color.id} className="asset-color">
        <AssetRow className="color-row" name={color.name} active={active} onSelect={() => setSelectedId(active ? null : color.id)}
          rename={{ label: "色の名前", onRename: (name) => onRename(color.id, name) }}
          leading={themes.length > 0
            ? <span className="asset-swatches" aria-hidden="true">{themes.map((item) =>
              <span key={item} className="asset-swatch" style={{ background: themeColorValue(color, item, themes) }} />)}</span>
            : <span className="asset-swatch" style={{ background: color.color }} aria-hidden="true" />}
          menu={(rename) => rowMenuEntries({ rename, duplicate: () => onDuplicate(color.id), remove: () => onDelete(color.id) })}>
          <span className="asset-row-value">{rgbColor(color.color).toUpperCase()}</span>
        </AssetRow>
        {active ? <div className="asset-color-editing">
          {themes.length > 0 && theme !== undefined && <Segmented<string> label="編集するテーマ" value={theme}
            options={themes.map((item) => ({ value: item, label: item }))} onChange={setEditingTheme} />}
          <div className="asset-color-editor">
            <Field key={`hex:${theme}`} label="HEX" className="asset-color-hex" value={rgbColor(value).slice(1).toUpperCase()}
              onCommit={(input) => recolor(parseHexInput(value, input))} />
            <Field key={`alpha:${theme}`} label="A" className="asset-color-alpha" inputMode="numeric" value={String(alphaByte(value))}
              onCommit={(input) => recolor(parseAlphaInput(value, input))} />
            {ownValue && <IconButton size="small" icon="reset" label={`${theme}の値を外す`} onClick={() => onSetThemeColor(color.id, theme!, null)} />}
          </div>
        </div> : null}
      </div>;
    })}
  </section>;
}
