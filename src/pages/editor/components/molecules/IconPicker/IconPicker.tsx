import { type CSSProperties, useEffect, useRef, useState } from "react";

import { Icon } from "@/pages/editor/components/atoms/Icon";
import { LucideGlyph } from "@/pages/editor/components/atoms/LucideGlyph";
import { iconNames, searchIcons } from "@/document/iconLibrary.ts";

/** 選択肢に並べるアイコン。検索が空なら名前の順に全部、そうでなければ名前の先頭で一致するものから。 */
export function iconResults(query: string): string[] {
  return query.trim() === "" ? iconNames("lucide") : searchIcons("lucide", query, Number.POSITIVE_INFINITY);
}

export const RECENT_ICON_LIMIT = 8;

/** 選んだアイコンを最近使ったものの先頭に入れ、8個までに切る。 */
export function pushRecentIcon(recent: readonly string[], name: string): string[] {
  return [name, ...recent.filter((item) => item !== name)].slice(0, RECENT_ICON_LIMIT);
}

interface IconPickerProps {
  /** 今のアイコン。一覧で淡い紫の地にする。 */
  selected?: string;
  recent?: readonly string[];
  onPick(name: string): void;
  onClose(): void;
  style?: CSSProperties;
}

// アイコンの選択肢。検索欄、最近使ったもの、検索に合うアイコンの一覧（1行8個）、末尾に選んでいるアイコンの名前を並べる。
// 外側を押すか Esc で閉じる。
export function IconPicker({ selected, recent = [], onPick, onClose, style }: IconPickerProps) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState<string | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) onClose(); };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [onClose]);
  const results = iconResults(query);
  const tile = (name: string) => <button key={name} type="button" className={`icon-picker-tile${name === selected ? " is-selected" : ""}`}
    aria-label={name} title={name} aria-pressed={name === selected} onClick={() => onPick(name)}
    onPointerEnter={() => setFocused(name)} onFocus={() => setFocused(name)}>
    <LucideGlyph name={name} />
  </button>;
  return <div ref={root} className="icon-picker" role="dialog" aria-label="アイコン" style={style}
    onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }}>
    <label className="icon-picker-search">
      <LucideGlyph name="search" />
      <input type="search" value={query} placeholder="検索" aria-label="アイコンを検索" autoFocus spellCheck={false}
        onChange={(event) => setQuery(event.currentTarget.value)} />
    </label>
    {recent.length > 0 && query.trim() === "" && <>
      <h3 className="icon-picker-heading">最近使ったもの</h3>
      <div className="icon-picker-grid">{recent.map(tile)}</div>
    </>}
    {query.trim() !== "" && <h3 className="icon-picker-heading">{query.trim()}</h3>}
    <div className="icon-picker-grid is-results">{results.map(tile)}</div>
    <div className="icon-picker-footer">
      <span>{focused ?? selected ?? ""}</span>
      <span className="icon-picker-library">lucide</span>
    </div>
  </div>;
}

interface IconPickerFieldProps {
  icon: string;
  recent?: readonly string[];
  onPick(name: string): void;
}

// アイコンの欄。今のアイコンと名前を出し、押すと選択肢をプロパティの左隣に欄の上端をそろえて開く。
export function IconPickerField({ icon, recent, onPick }: IconPickerFieldProps) {
  const [open, setOpen] = useState<CSSProperties | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  return <div className="icon-picker-field-anchor">
    <button ref={button} type="button" className="icon-picker-field" aria-haspopup="dialog" aria-expanded={open !== null}
      onClick={() => {
        if (open) { setOpen(null); return; }
        const rect = button.current!.getBoundingClientRect();
        const panel = button.current!.closest("aside")?.getBoundingClientRect() ?? rect;
        setOpen({ position: "fixed", top: rect.top, left: Math.max(8, panel.left - 300 - 8) });
      }}>
      <LucideGlyph name={icon} />
      <span className="icon-picker-field-name">{icon}</span>
      <Icon name="chevronDown" />
    </button>
    {open && <IconPicker selected={icon} recent={recent} style={open} onClose={() => setOpen(null)} onPick={(name) => { setOpen(null); onPick(name); }} />}
  </div>;
}
