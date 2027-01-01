import { Fragment, useRef, useState } from "react";

import { AssetHeader } from "@/pages/editor/components/organisms/AssetsPanel/AssetHeader.tsx";
import { AssetRow } from "@/pages/editor/components/molecules/AssetRow";
import type { EmbeddedFont } from "@/document/types";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import type { MenuEntry } from "@/pages/editor/components/molecules/Menu";
import { embeddedFontCssName, fontByteLength, fontFamiliesOf } from "@/document/fonts.ts";

export interface FontFilesSectionProps {
  /** 埋め込んだフォントファイル。 */
  fonts: readonly EmbeddedFont[];
  /** 読み込めなかったフォントファイルの ID。 */
  failedIds: readonly string[];
  /** そのファミリを使っているテキストとフォントの変数の数。ファミリの最後のファイルを外せるかに使う。 */
  usage(family: string): number;
  onImport(files: File[]): void;
  /** 文書で使っている文字とよく使う文字に絞り、容量を減らす。 */
  onSubset(id: string): void;
  onRemove(id: string): void;
}

/** ドロップや選んだファイルのうち、ttf・otf のもの。 */
export function fontFilesOf(files: FileList | readonly File[]): File[] {
  return [...files].filter((file) => /\.(ttf|otf)$/i.test(file.name));
}

const WEIGHT_NAMES: Record<number, string> = { 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" };

/** ファイルの行の名前。太さの名前と値（可変フォントは範囲）、斜体なら Italic を添える。 @internal */
export function fontFileLabel(font: Pick<EmbeddedFont, "style" | "weight">): string {
  const [min, max] = font.weight;
  const italic = font.style === "italic" ? "Italic" : "";
  if (min !== max) return [`${min}–${max}`, italic].filter(Boolean).join(" ");
  return [WEIGHT_NAMES[min] ?? "", italic, String(min)].filter(Boolean).join(" ");
}

/** data URI のフォントデータの大きさ（バイトを KB・MB で）。 @internal */
export function fontFileSize(source: string): string {
  const bytes = fontByteLength(source);
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// フォントファイルの行の「⋯」メニュー。ファミリの最後のファイルを使っているテキストかフォントの変数があるときは外せなくし、使っている数を添える。
/** @internal */
export function fontFileMenuEntries(usage: number, actions: { subset(): void; remove(): void }): MenuEntry[] {
  return [{ type: "item", label: "文字を絞る", onSelect: actions.subset }, { type: "item", label: "外す", disabled: usage > 0, detail: usage > 0 ? `${usage} 箇所で使用` : undefined, onSelect: actions.remove }];
}

// フォントファイルの節。ファミリごとにまとめ、ファミリの行に名前（そのフォントで）とファイルの数、ファイルの行に太さと大きさを出す。
// 読み込めなかったファイルは警告のアイコンと薄い名前に「読み込み失敗」の札を付ける。見出しの取り込みで ttf・otf を選ぶ。
export function FontFilesSection({ fonts, failedIds, usage: usageOf, onImport, onSubset, onRemove }: FontFilesSectionProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  return <section className="asset-section" aria-label="フォントファイル">
    <AssetHeader title="フォントファイル" count={fonts.length} actions={<IconButton icon="import" label="フォントファイルを取り込む" onClick={() => input.current?.click()} />} />
    <input ref={input} className="image-file-input" type="file" accept=".ttf,.otf,font/ttf,font/otf" multiple tabIndex={-1} aria-label="フォントファイル"
      onChange={(event) => {
        const files = fontFilesOf(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        if (files.length > 0) onImport(files);
      }} />
    {fontFamiliesOf(fonts).map(({ family, files }) => <Fragment key={family}>
      <div className="asset-row font-family-row">
        <span className="asset-row-name font-family-name" style={{ fontFamily: `"${embeddedFontCssName(family)}", sans-serif` }}>{family}</span>
        <span className="asset-row-value">{files.length}</span>
      </div>
      {files.map((font) => {
        const active = font.id === selectedId;
        const failed = failedIds.includes(font.id);
        const usage = files.length === 1 ? usageOf(family) : 0;
        return <AssetRow key={font.id} className={failed ? "font-file-row is-failed" : "font-file-row"} name={fontFileLabel(font)} menuName={`${family} ${fontFileLabel(font)}`}
          active={active} onSelect={() => setSelectedId(active ? null : font.id)} leading={failed && <Icon name="alert" />}
          menu={() => fontFileMenuEntries(usage, { subset: () => onSubset(font.id), remove: () => onRemove(font.id) })}>
          {failed ? <span className="asset-tag">読み込み失敗</span> : <span className="asset-row-value">{fontFileSize(font.source)}</span>}
        </AssetRow>;
      })}
    </Fragment>)}
  </section>;
}
