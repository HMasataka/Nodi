import { useState } from "react";

import type { FrameLayoutPatch } from "@/document/commands/index.ts";
import { DEFAULT_GRID_COLUMNS, type FrameNode, type GridColumn, type LayoutAlignment, type LayoutJustify, type LayoutMode, MAX_GRID_COLUMNS, type Padding, type SpacingToken } from "@/document/types";
import { uniformPadding, uniformPaddingValue } from "@/document/padding.ts";

import { Checkbox } from "@/pages/editor/components/atoms/Checkbox";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";

const MODES: readonly { value: LayoutMode; label: string }[] = [{ value: "none", label: "なし" }, { value: "vertical", label: "縦" }, { value: "horizontal", label: "横" }, { value: "grid", label: "グリッド" }];
const ALIGNMENTS = [{ value: "start", label: "始点" }, { value: "center", label: "中央" }, { value: "end", label: "終点" }] as const;
const TEXT_ALIGNMENTS = [...ALIGNMENTS, { value: "baseline", label: "文字" }] as const;
const JUSTIFY: readonly { value: LayoutJustify; label: string }[] = [...ALIGNMENTS, { value: "space-between", label: "均等" }];
const COLUMN_MODES: readonly { value: GridColumn["mode"]; label: string }[] = [{ value: "fixed", label: "固定" }, { value: "fill", label: "割合" }, { value: "hug", label: "内容" }];
// 4辺は上の行に上・下、下の行に左・右を並べ、縦と横の余白を行で見分けられるようにする。
const SIDE_ROWS = [[["top", "上"], ["bottom", "下"]], [["left", "左"], ["right", "右"]]] as const;

type SpacingKey = "gap" | "padding";

// 余白は角丸と同じく1つの値でまとめて入力し、右端の切り換えで4辺を別々に入力する。辺ごとに値が違うときは最初から4辺を出す。
// 共通余白を参照しているあいだは共通値を出して直接の入力を止める。辺ごとに値を入れると参照を外す。
export function PaddingFields({ padding, token, onChange }: { padding: Padding; token?: SpacingToken; onChange(padding: number | Padding): void }) {
  const uniform = token ? token.value : uniformPaddingValue(padding);
  const mixed = uniform === null;
  const [separate, setSeparate] = useState(mixed);
  const [wasMixed, setWasMixed] = useState(mixed);
  // 開いた後に（元に戻すなどで）辺ごとの値が違うようになったときも、4辺を出す。
  if (wasMixed !== mixed) {
    setWasMixed(mixed);
    if (mixed) setSeparate(true);
  }
  const sides = token ? uniformPadding(token.value) : padding;
  return <div className="padding-fields">
    <div className="padding-row">
      <NumberField className="is-wide-label" label={OVERRIDE_LABELS.padding} range={{ min: 0 }} disabled={separate || !!token}
        value={uniform} placeholder={uniform === null ? "混在" : undefined} onCommit={onChange} />
      <IconButton icon="padding" label="4辺を別々に入力" pressed={separate} onClick={() => setSeparate(!separate)} />
    </div>
    {separate && SIDE_ROWS.map((row) => <div key={row[0][0]} className="field-pair">
      {row.map(([side, label]) => <NumberField key={side} className="is-wide-label" label={label} aria-label={`${label}の余白`} range={{ min: 0 }}
        value={sides[side]} onCommit={(value) => onChange({ ...sides, [side]: value })} />)}
    </div>)}
  </div>;
}

// 間隔と余白は、直接の値か、アセットの余白（共通値）の参照を持つ。参照中は共通値を出して直接の入力を止める。
function SpacingFields({ node, tokens, onChange }: { node: FrameNode; tokens: SpacingToken[]; onChange(patch: FrameLayoutPatch): void }) {
  const fields: readonly [SpacingKey, string][] = [["gap", OVERRIDE_LABELS.gap], ["padding", OVERRIDE_LABELS.padding]];
  const refOf = (key: SpacingKey) => key === "gap" ? node.gapRef : node.paddingRef;
  const tokenOf = (key: SpacingKey) => tokens.find((token) => token.id === refOf(key));
  const options = [{ value: "", label: "直接指定" }, ...tokens.map((token) => ({ value: token.id, label: `${token.name} · ${token.value}px` }))];
  return <>
    <NumberField className="is-wide-label" label={OVERRIDE_LABELS.gap} range={{ min: 0 }}
      value={tokenOf("gap")?.value ?? node.gap} disabled={!!node.gapRef} onCommit={(gap) => onChange({ gap })} />
    <PaddingFields padding={node.padding} token={tokenOf("padding")} onChange={(padding) => onChange({ padding })} />
    {tokens.length > 0 && <div className="field-pair">
      {fields.map(([key, label]) => <SelectField key={key} className="is-wide-label" label={label} aria-label={`${label}の共通値`} value={refOf(key) ?? ""}
        options={options} onChange={(id) => onChange(key === "gap" ? { gapRef: id || null } : { paddingRef: id || null })} />)}
    </div>}
    {fields.flatMap(([key, label]) => { const token = tokenOf(key); return token ? [<p key={key} className="spacing-reference-note">{label}：{token.name} · 共通値を編集すると反映</p>] : []; })}
  </>;
}

// グリッドの列と行の高さ。列は数を入れて増減し、増えた列は最後の列と同じ幅にする。
function GridFields({ node, onChange }: { node: FrameNode; onChange(patch: FrameLayoutPatch): void }) {
  const columns = node.gridColumns ?? DEFAULT_GRID_COLUMNS;
  const setColumn = (index: number, column: GridColumn) => onChange({ gridColumns: columns.map((item, at) => at === index ? column : item) });
  return <>
    <NumberField className="is-wide-label" label="列数" range={{ min: 1, max: MAX_GRID_COLUMNS, integer: true }} value={columns.length}
      onCommit={(count) => onChange({ gridColumns: Array.from({ length: count }, (_, index) => columns[index] ?? columns[columns.length - 1]) })} />
    {columns.map((column, index) => <div key={index} className="field-pair">
      <SelectField className="is-wide-label" label={`列${index + 1}`} aria-label={`列${index + 1}の幅の決め方`} value={column.mode} options={COLUMN_MODES}
        onChange={(mode) => setColumn(index, mode === "fixed" ? { mode, size: 100 } : { mode })} />
      {column.mode !== "hug" && <NumberField label={column.mode === "fixed" ? "px" : "比"} aria-label={`列${index + 1}の${column.mode === "fixed" ? "幅" : "割合"}`} range={{ above: 0 }}
        value={column.size ?? 1} onCommit={(size) => setColumn(index, { mode: column.mode, size })} />}
    </div>)}
    {/* 空欄は行ごとに内容に合わせる。 */}
    <NumberField className="is-wide-label" label={OVERRIDE_LABELS.gridRowHeight} range={{ above: 0 }} value={node.gridRowHeight ?? null} placeholder="内容"
      onCommit={(gridRowHeight) => onChange({ gridRowHeight })} onClear={() => onChange({ gridRowHeight: null })} />
  </>;
}

// フレームの節。自動レイアウトの向き、間隔と余白、揃えと配分、はみ出しを隠すを並べる。向きが「なし」のときは並べ方の設定を出さない。
export function FrameLayoutEditor({ node, tokens = [], onChange, onClipContent }: {
  node: FrameNode; tokens?: SpacingToken[]; onChange(patch: FrameLayoutPatch): void; onClipContent?(clip: boolean): void;
}) {
  return <div className="frame-layout-fields">
    <Segmented<LayoutMode> label={OVERRIDE_LABELS.layoutMode} value={node.layoutMode} options={MODES} onChange={(layoutMode) => onChange({ layoutMode })} />
    {node.layoutMode !== "none" && <>
      <SpacingFields node={node} tokens={tokens} onChange={onChange} />
      {node.layoutMode === "horizontal" && <Checkbox label={OVERRIDE_LABELS.layoutWrap} checked={node.layoutWrap} onChange={(layoutWrap) => onChange({ layoutWrap })} />}
      {/* 空欄は間隔と同じ値を使う。 */}
      {(node.layoutMode === "grid" || node.layoutMode === "horizontal" && node.layoutWrap) && <NumberField className="is-wide-label" label={OVERRIDE_LABELS.rowGap} range={{ min: 0 }} value={node.rowGap ?? null}
        placeholder={String(tokens.find((token) => token.id === node.gapRef)?.value ?? node.gap)} onCommit={(rowGap) => onChange({ rowGap })} onClear={() => onChange({ rowGap: null })} />}
      {node.layoutMode === "grid" && <GridFields node={node} onChange={onChange} />}
      <Segmented<LayoutAlignment> label={OVERRIDE_LABELS.alignItems} options={node.layoutMode === "vertical" ? ALIGNMENTS : TEXT_ALIGNMENTS}
        value={node.layoutMode === "vertical" && node.alignItems === "baseline" ? "start" : node.alignItems} onChange={(alignItems) => onChange({ alignItems })} />
      <Segmented<LayoutJustify> label={OVERRIDE_LABELS.justifyContent} options={node.layoutMode === "grid" ? ALIGNMENTS : JUSTIFY}
        value={node.layoutMode === "grid" && node.justifyContent === "space-between" ? "start" : node.justifyContent} onChange={(justifyContent) => onChange({ justifyContent })} />
    </>}
    {onClipContent && <Checkbox label={OVERRIDE_LABELS.clipContent} checked={node.clipContent} onChange={onClipContent} />}
  </div>;
}
