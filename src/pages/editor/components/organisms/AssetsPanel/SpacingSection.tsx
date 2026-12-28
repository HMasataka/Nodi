import { useState } from "react";

import { AssetHeader } from "@/pages/editor/components/organisms/AssetsPanel/AssetHeader.tsx";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { numberedName } from "@/document/commands/naming.ts";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import type { SpacingToken } from "@/document/types";
import { AssetRow, rowMenuEntries } from "@/pages/editor/components/molecules/AssetRow";

export interface SpacingSectionProps {
  tokens: readonly SpacingToken[];
  /** 余白ごとの参照数。削除したときに px 値で固定される箇所の数として示す。 */
  usages: Record<string, number>;
  onCreate(name: string, value: number): void;
  onRename(id: string, name: string): void;
  onValue(id: string, value: number): void;
  onRemove(id: string): void;
}

// 追加する余白の名前。「余白 1」から順に、使われていない番号を選ぶ。
export function nextSpacingName(tokens: readonly SpacingToken[]): string {
  return numberedName("余白", tokens.map((token) => token.name));
}

export function SpacingSection({ tokens, usages, onCreate, onRename, onValue, onRemove }: SpacingSectionProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [count, setCount] = useState(tokens.length);
  // 追加した余白をすぐ編集できるよう、増えたときは末尾の行を選ぶ。
  if (count !== tokens.length) {
    setCount(tokens.length);
    if (tokens.length > count) setSelectedId(tokens[tokens.length - 1].id);
  }
  return <section className="asset-section" aria-label="余白">
    <AssetHeader title="余白" count={tokens.length}
      actions={<IconButton icon="plus" label="余白を追加" onClick={() => onCreate(nextSpacingName(tokens), 8)} />} />
    {tokens.map((token) => {
      const active = token.id === selectedId;
      const usage = usages[token.id] ?? 0;
      return <div key={token.id} className="asset-spacing">
        {/* 参照されている余白を削除すると、参照先は削除前の px 値で固定される。 */}
        <AssetRow className="spacing-row" name={token.name} active={active} onSelect={() => setSelectedId(active ? null : token.id)}
          rename={{ label: "余白の名前", onRename: (name) => onRename(token.id, name) }}
          menu={(rename) => rowMenuEntries({ rename, remove: () => onRemove(token.id) })}>
          <span className="asset-row-value">{token.value}</span>
        </AssetRow>
        {active ? <div className="asset-spacing-editor">
          <NumberField label="px" type="text" inputMode="decimal" range={{ min: 0 }} value={token.value} onCommit={(value) => onValue(token.id, value)} />
          <span className="asset-spacing-usage">{usage} 箇所で使用</span>
        </div> : null}
      </div>;
    })}
  </section>;
}
