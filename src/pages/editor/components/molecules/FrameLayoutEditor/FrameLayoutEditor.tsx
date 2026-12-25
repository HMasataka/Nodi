import { useState } from "react";

import type { FrameLayoutPatch } from "@/document/commands/index.ts";
import type { FrameNode, LayoutAlignment, LayoutJustify, LayoutMode, Padding, SpacingToken } from "@/document/types";
import { uniformPadding, uniformPaddingValue } from "@/document/padding.ts";

import { Checkbox } from "@/pages/editor/components/atoms/Checkbox";
import { Field } from "@/pages/editor/components/atoms/Field";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";

const MODES: readonly { value: LayoutMode; label: string }[] = [{ value: "none", label: "なし" }, { value: "vertical", label: "縦" }, { value: "horizontal", label: "横" }];
const ALIGNMENTS: readonly { value: LayoutAlignment; label: string }[] = [{ value: "start", label: "始点" }, { value: "center", label: "中央" }, { value: "end", label: "終点" }];
const JUSTIFY: readonly { value: LayoutJustify; label: string }[] = [...ALIGNMENTS, { value: "space-between", label: "均等" }];
// 4辺は上の行に上・下、下の行に左・右を並べ、縦と横の余白を行で見分けられるようにする。
const SIDE_ROWS = [[["top", "上"], ["bottom", "下"]], [["left", "左"], ["right", "右"]]] as const;

function parseSpacing(raw: string, current: number | null): number | null {
  const value = Number(raw);
  return raw.trim() !== "" && Number.isFinite(value) && value >= 0 && value !== current ? value : null;
}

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
      <Field className="is-wide-label" label={OVERRIDE_LABELS.padding} type="number" min="0" step="any" disabled={separate || !!token}
        value={uniform === null ? "" : String(uniform)} placeholder={uniform === null ? "混在" : undefined}
        onCommit={(raw) => { const value = parseSpacing(raw, uniform); if (value !== null) onChange(value); }} />
      <IconButton icon="padding" label="4辺を別々に入力" pressed={separate} onClick={() => setSeparate(!separate)} />
    </div>
    {separate && SIDE_ROWS.map((row) => <div key={row[0][0]} className="field-pair">
      {row.map(([side, label]) => <Field key={side} className="is-wide-label" label={label} aria-label={`${label}の余白`} type="number" min="0" step="any"
        value={String(sides[side])}
        onCommit={(raw) => { const value = parseSpacing(raw, token ? null : sides[side]); if (value !== null) onChange({ ...sides, [side]: value }); }} />)}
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
    <Field className="is-wide-label" label={OVERRIDE_LABELS.gap} type="number" min="0" step="any"
      value={String(tokenOf("gap")?.value ?? node.gap)} disabled={!!node.gapRef}
      onCommit={(raw) => { const value = parseSpacing(raw, node.gap); if (value !== null) onChange({ gap: value }); }} />
    <PaddingFields padding={node.padding} token={tokenOf("padding")} onChange={(padding) => onChange({ padding })} />
    {tokens.length > 0 && <div className="field-pair">
      {fields.map(([key, label]) => <SelectField key={key} className="is-wide-label" label={label} aria-label={`${label}の共通値`} value={refOf(key) ?? ""}
        options={options} onChange={(id) => onChange(key === "gap" ? { gapRef: id || null } : { paddingRef: id || null })} />)}
    </div>}
    {fields.flatMap(([key, label]) => { const token = tokenOf(key); return token ? [<p key={key} className="spacing-reference-note">{label}：{token.name} · 共通値を編集すると反映</p>] : []; })}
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
      <Segmented<LayoutAlignment> label={OVERRIDE_LABELS.alignItems} value={node.alignItems} options={ALIGNMENTS} onChange={(alignItems) => onChange({ alignItems })} />
      <Segmented<LayoutJustify> label={OVERRIDE_LABELS.justifyContent} value={node.justifyContent} options={JUSTIFY} onChange={(justifyContent) => onChange({ justifyContent })} />
    </>}
    {onClipContent && <Checkbox label={OVERRIDE_LABELS.clipContent} checked={node.clipContent} onChange={onClipContent} />}
  </div>;
}
