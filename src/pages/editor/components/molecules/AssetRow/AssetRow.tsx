import { type ReactNode, type Ref, useState } from "react";

import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { RenameInput } from "@/pages/editor/components/atoms/RenameInput";
import { Menu, type MenuEntry } from "@/pages/editor/components/molecules/Menu";

// 行の「⋯」メニューは、パネルの中の節を隠さないようパネルの右隣（8px 外）に、開いたボタンの高さで開く。
export function besidePanel(opener: HTMLElement): { top: number; left: number } {
  const panel = opener.closest("aside")?.getBoundingClientRect() ?? opener.getBoundingClientRect();
  return { top: opener.getBoundingClientRect().top, left: panel.right + 8 };
}

// 名前を変えられる行の「⋯」メニュー。配置と複製は、渡した行だけに出す。
export function rowMenuEntries(actions: { place?(): void; rename(): void; duplicate?(): void; remove(): void }): MenuEntry[] {
  return [
    ...(actions.place ? [{ type: "item", label: "キャンバスに配置", onSelect: actions.place } as const] : []),
    { type: "item", label: "名前を変更", onSelect: actions.rename },
    ...(actions.duplicate ? [{ type: "item", label: "複製", onSelect: actions.duplicate } as const] : []),
    { type: "separator" },
    { type: "item", label: "削除", onSelect: actions.remove },
  ];
}

type AssetRowProps = {
  ref?: Ref<HTMLDivElement>;
  className: string;
  name: string;
  active?: boolean;
  /** 名前を押したとき。渡さない行は選べない。 */
  onSelect?(): void;
  /** 名前の変更。渡すと、名前のダブルクリックでも変更の欄を開く。 */
  rename?: { label: string; onRename(name: string): void };
  /** 名前の左に置くアイコンや色の見本。 */
  leading?: ReactNode;
  /** 名前の右に置く値や札。 */
  children?: ReactNode;
  /** 「⋯」の左に並べる操作。 */
  actions?: ReactNode;
  menu(startRename: () => void): MenuEntry[];
  /** 操作の対象の呼び名。同じ名前の行を見分けるときに渡す。 */
  menuName?: string;
  /** 操作を出すか。省くと、選んでいる行だけに出す。 */
  showsActions?: boolean;
};

// アセットの行。名前を押して選び、その場で名前を変え、右端の「⋯」から操作する。
export function AssetRow({ ref, className, name, active = false, onSelect, rename, leading, children, actions, menu, menuName = name, showsActions = active }: AssetRowProps) {
  const [renaming, setRenaming] = useState(false);
  const startRename = () => setRenaming(true);
  const onDoubleClick = rename && startRename;
  return <div ref={ref} className={`asset-row ${className}${active ? " is-active" : ""}`}>
    {leading}
    {renaming && rename && <RenameInput value={name} label={rename.label}
      onDone={(next) => { setRenaming(false); if (next !== null) rename.onRename(next); }} />}
    {!renaming && (onSelect
      ? <button type="button" className="asset-row-name" aria-pressed={active} onClick={onSelect} onDoubleClick={onDoubleClick}>{name}</button>
      : <span className="asset-row-name" onDoubleClick={onDoubleClick}>{name}</span>)}
    {children}
    {showsActions && <div className="asset-row-actions">
      {actions}
      <Menu label={`${menuName}の操作`} fixedTo={besidePanel} entries={menu(startRename)}
        trigger={(trigger) => <IconButton size="small" {...trigger} icon="more" label={`${menuName}の操作`} />} />
    </div>}
  </div>;
}
