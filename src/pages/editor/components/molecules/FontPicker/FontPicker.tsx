import { type CSSProperties, useEffect, useRef, useState } from "react";

import { Icon } from "@/pages/editor/components/atoms/Icon";
import { LucideGlyph } from "@/pages/editor/components/atoms/LucideGlyph";
import { resolvedTextFont } from "@/document/textFonts.ts";
import { TEXT_FONT_FAMILIES } from "@/document/types";

const BUILTIN_LABELS: Record<string, string> = { default: "標準", system: "システム", serif: "セリフ", monospace: "等幅" };

/** 書体の表示名。組み込みは日本語の名前、埋め込みはファミリ名。 */
export function fontFamilyLabel(family: string): string {
  return BUILTIN_LABELS[family] ?? family;
}

/** 選択肢に並べる書体。名前（表示名とファミリ名）に検索の語を含むものに絞り、組み込みと埋め込みに分ける。 */
export function fontChoices(embedded: readonly string[], query: string): { builtin: string[]; embedded: string[] } {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (family: string) => words.every((word) => family.toLowerCase().includes(word) || fontFamilyLabel(family).toLowerCase().includes(word));
  return { builtin: TEXT_FONT_FAMILIES.filter(matches), embedded: embedded.filter(matches) };
}

interface FontPickerFieldProps {
  label: string;
  value: string;
  /** 文書に埋め込んだファミリ名。 */
  families?: readonly string[];
  onChange(family: string): void;
}

// 書体の欄。押すとプロパティの左隣に、欄の上端をそろえて検索付きの選択肢を開く。開いているあいだは欄を淡い紫の地にする。
// 選択肢は組み込みと埋め込みを分け、ファミリ名をその書体で出し、選んでいる書体に印を付ける。選ぶか、外側を押すか、Esc で閉じる。
export function FontPickerField({ label, value, families = [], onChange }: FontPickerFieldProps) {
  const [open, setOpen] = useState<CSSProperties | null>(null);
  const [query, setQuery] = useState("");
  const anchor = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => { if (!anchor.current?.contains(event.target as Node)) setOpen(null); };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);
  const choices = fontChoices(families, query);
  const choice = (family: string) => <button key={family} type="button" role="menuitemradio" aria-checked={family === value} className="font-choice"
    onClick={() => { setOpen(null); setQuery(""); if (family !== value) onChange(family); }}>
    <span className="font-choice-check" aria-hidden="true">{family === value ? <Icon name="check" /> : null}</span>
    <span className="font-choice-name" style={{ fontFamily: resolvedTextFont({ fontFamily: family, fontWeight: 400 }).fontFamily }}>{fontFamilyLabel(family)}</span>
  </button>;
  return <div ref={anchor} className="font-picker-anchor">
    <button ref={button} type="button" className={`field font-picker-field${open ? " is-open" : ""}`} aria-haspopup="dialog" aria-expanded={open !== null}
      onClick={() => {
        if (open) { setOpen(null); return; }
        const rect = button.current!.getBoundingClientRect();
        const panel = button.current!.closest("aside")?.getBoundingClientRect() ?? rect;
        setOpen({ position: "fixed", top: rect.top, left: Math.max(8, panel.left - 260 - 8) });
      }}>
      <span className="field-label-text">{label}</span>
      <span className="font-picker-value">{fontFamilyLabel(value)}</span>
      <Icon name="chevronDown" />
    </button>
    {open && <div className="font-picker" role="dialog" aria-label={label} style={open}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); setOpen(null); button.current?.focus(); } }}>
      <label className="icon-picker-search">
        <LucideGlyph name="search" />
        <input type="search" value={query} placeholder="検索" aria-label="書体を検索" autoFocus spellCheck={false} onChange={(event) => setQuery(event.currentTarget.value)} />
      </label>
      {choices.builtin.length > 0 && <><h3 className="icon-picker-heading">組み込み</h3>{choices.builtin.map(choice)}</>}
      {choices.embedded.length > 0 && <><h3 className="icon-picker-heading">埋め込み</h3>{choices.embedded.map(choice)}</>}
    </div>}
  </div>;
}
