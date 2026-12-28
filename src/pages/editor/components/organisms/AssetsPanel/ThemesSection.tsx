import { AssetHeader } from "@/pages/editor/components/organisms/AssetsPanel/AssetHeader.tsx";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { AssetRow, rowMenuEntries } from "@/pages/editor/components/molecules/AssetRow";

export interface ThemesSectionProps {
  /** 文書のテーマ名。最初のテーマが既定。 */
  themes: readonly string[];
  onCreate(): void;
  onRename(from: string, to: string): void;
  onRemove(theme: string): void;
}

// テーマの節。名前を並べ、既定（最初）のテーマに札を付ける。テーマを持たない文書では見出しと「＋」だけを出す。
export function ThemesSection({ themes, onCreate, onRename, onRemove }: ThemesSectionProps) {
  return <section className="asset-section" aria-label="テーマ">
    <AssetHeader title="テーマ" count={themes.length} actions={<IconButton icon="plus" label="テーマを追加" onClick={onCreate} />} />
    {themes.map((theme, index) => <AssetRow key={theme} className="theme-row" name={theme} showsActions
      rename={{ label: "テーマの名前", onRename: (name) => onRename(theme, name) }}
      menu={(rename) => rowMenuEntries({ rename, remove: () => onRemove(theme) })}>
      {index === 0 && <span className="asset-tag">既定</span>}
    </AssetRow>)}
  </section>;
}
