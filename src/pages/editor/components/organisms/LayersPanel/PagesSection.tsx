import { AssetHeader } from "@/pages/editor/components/organisms/AssetsPanel/AssetHeader.tsx";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import type { Page } from "@/document/types.ts";
import { AssetRow, rowMenuEntries } from "@/pages/editor/components/molecules/AssetRow";

export interface PagesSectionProps {
  pages: readonly Page[];
  pageId: string;
  onSelect(id: string): void;
  onAdd(): void;
  onRename(id: string, name: string): void;
  onMove(id: string, index: number): void;
  onRemove(id: string): void;
}

// ページの節。行を押すとそのページを表示し、名前・順番・削除は「⋯」から変える。
export function PagesSection({ pages, pageId, onSelect, onAdd, onRename, onMove, onRemove }: PagesSectionProps) {
  return <section className="asset-section pages-section" aria-label="ページ">
    <AssetHeader title="ページ" count={pages.length} actions={<IconButton icon="plus" label="ページを追加" onClick={onAdd} />} />
    {pages.map((page, index) => <AssetRow key={page.id} className="page-row" name={page.name} active={page.id === pageId} onSelect={() => { if (page.id !== pageId) onSelect(page.id); }}
      rename={{ label: "ページの名前", onRename: (name) => onRename(page.id, name) }}
      menu={(rename) => {
        const [renameEntry, separator, remove] = rowMenuEntries({ rename, remove: () => onRemove(page.id) });
        return [renameEntry,
          { type: "item", label: "上へ", disabled: index === 0, onSelect: () => onMove(page.id, index - 1) },
          { type: "item", label: "下へ", disabled: index === pages.length - 1, onSelect: () => onMove(page.id, index + 1) },
          separator, { ...remove, disabled: pages.length === 1 } as typeof remove];
      }} />)}
  </section>;
}
