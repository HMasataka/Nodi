import type { ReactNode } from "react";

// 節の見出し。名前の直後に件数を置き、追加などの操作を右端にそろえる。
export function AssetHeader({ title, count, actions }: { title: string; count: number; actions?: ReactNode }) {
  return <div className="asset-header">
    <h2 className="asset-header-title">{title}<span className="asset-header-count">{count}</span></h2>
    {actions ? <div className="asset-header-actions">{actions}</div> : null}
  </div>;
}
