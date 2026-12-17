import { useState } from "react";

import type { Border, BorderEdge, BoxStyle, Color, ShapeStyle, Stroke } from "@/document/types.ts";

import { Checkbox } from "@/pages/editor/components/atoms/Checkbox";
import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { Field } from "@/pages/editor/components/atoms/Field";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { VariableBinding, type VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";

export type StrokeScope = "all" | keyof Border;
export type StrokePatch = { stroke?: Stroke | null; border?: Border };

const SCOPES: readonly { value: StrokeScope; label: string }[] = [
  { value: "all", label: "全辺" }, { value: "top", label: "上" }, { value: "right", label: "右" }, { value: "bottom", label: "下" }, { value: "left", label: "左" },
];
export const DEFAULT_STROKE: Stroke = { color: "#000000", width: 1 };
/** 破線に切り換えたときに始める線と隙間の長さ（px）。 */
export const DEFAULT_STROKE_DASH: readonly number[] = [4, 2];
type DashMode = "solid" | "dashed";
const DASH_MODES: readonly { value: DashMode; label: string }[] = [{ value: "solid", label: "実線" }, { value: "dashed", label: "破線" }];

// 線を持っているか。全辺の線か、いずれかの辺の線があれば持っているとみなす。
export function hasStroke(style: ShapeStyle | BoxStyle): boolean {
  return style.stroke !== null || ("border" in style && Object.keys(style.border).length > 0);
}

function parseWidth(raw: string): number {
  return raw.trim() === "" ? NaN : Number(raw);
}

// 線の色と太さ。矩形とフレームは、全辺・上・右・下・左を切り換えて辺ごとの線を編集する。辺ごとの線は角丸が 0 のときだけ使える。
export function StrokeEditor({ style, onChange, binding }: { style: ShapeStyle | BoxStyle; onChange(patch: StrokePatch): void; binding?: VariableBindings }) {
  const border = "border" in style ? style.border : null;
  const rounded = "cornerRadii" in style && Object.values(style.cornerRadii).some((radius) => radius !== 0);
  const [scope, setScope] = useState<StrokeScope>("all");
  const active: StrokeScope = border && !rounded ? scope : "all";
  const edge = active === "all" ? style.stroke : border?.[active] ?? null;
  const current = edge ?? style.stroke ?? DEFAULT_STROKE;
  function update(next: Stroke | null) {
    if (active === "all") { onChange({ stroke: next }); return; }
    const updated: Border = { ...border };
    // 辺ごとの線は破線を持たないので、全辺の線から写すときも色と太さだけを残す。
    if (next) updated[active] = { color: next.color, width: next.width } satisfies BorderEdge;
    else delete updated[active];
    onChange({ border: updated });
  }
  return <div className="stroke-editor">
    {border && !rounded && <Segmented<StrokeScope> label="線を引く辺" value={active} options={SCOPES} onChange={setScope} />}
    {active !== "all" && <Checkbox label="この辺に線を引く" checked={edge !== null} onChange={(checked) => update(checked ? { ...current } : null)} />}
    <ColorField label="色" value={current.color} fallback={DEFAULT_STROKE.color}
      onChange={(color: Color) => update({ ...current, color })} />
    {/* 変数から参照できるのは全辺の線の太さだけ。 */}
    <VariableBinding label="太さ" type="number" variables={binding?.variables} boundId={active === "all" ? binding?.refs?.strokeWidth : undefined}
      onBind={binding && active === "all" ? (id) => binding.onBind("strokeWidth", id) : undefined}>
      <Field className="is-wide-label" label="太さ" type="number" min="0" step="any" value={String(current.width)}
        onCommit={(raw) => update({ ...current, width: parseWidth(raw) })} />
    </VariableBinding>
    {active === "all" && <StrokeDashFields stroke={current} onChange={update} />}
  </div>;
}

// 実線と破線の切り換えと、破線の線と隙間の長さ。3つ以上の長さを持つ線は最初の線と隙間を出し、欄を変えると2つの並びに置き換える。
export function StrokeDashFields({ stroke, onChange }: { stroke: Stroke; onChange(next: Stroke): void }) {
  const dash = stroke.dash;
  const solid: Stroke = { color: stroke.color, width: stroke.width };
  const line = dash?.[0] ?? DEFAULT_STROKE_DASH[0];
  // 奇数個の並びは繰り返して使うので、1つだけなら隙間も同じ長さになる。
  const gap = dash ? dash[1 % dash.length] : DEFAULT_STROKE_DASH[1];
  return <>
    <Segmented<DashMode> label="線の種類" value={dash ? "dashed" : "solid"} options={DASH_MODES}
      onChange={(mode) => onChange(mode === "dashed" ? { ...solid, dash: [...DEFAULT_STROKE_DASH] } : solid)} />
    {dash && <div className="field-pair">
      <Field key={`dash-line:${line}`} className="is-wide-label" label="線" type="number" min="0" step="any" value={String(line)}
        onCommit={(raw) => onChange({ ...solid, dash: [parseWidth(raw), gap] })} />
      <Field key={`dash-gap:${gap}`} className="is-wide-label" label="隙間" type="number" min="0" step="any" value={String(gap)}
        onCommit={(raw) => onChange({ ...solid, dash: [line, parseWidth(raw)] })} />
    </div>}
  </>;
}
