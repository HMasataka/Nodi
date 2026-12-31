import { solidColor } from "@/document/fill.ts";
import { useState } from "react";
import { FillEditor, SOLID_OR_GRADIENT_KINDS } from "@/pages/editor/components/molecules/FillEditor";

import type { Border, BorderEdge, BoxStyle, ShapeStyle, SolidOrGradient, Stroke, StrokeAlign, StrokeCap, StrokeJoin } from "@/document/types.ts";
import { DEFAULT_STROKE_CAP, DEFAULT_STROKE_JOIN, defaultStrokeAlign } from "@/document/stroke.ts";

import { Checkbox } from "@/pages/editor/components/atoms/Checkbox";
import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { VariableBinding, type VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";

export type StrokeScope = "all" | keyof Border;
export type StrokePatch = { stroke?: Stroke | null; border?: Border };

const SCOPES: readonly { value: StrokeScope; label: string }[] = [
  { value: "all", label: "全辺" }, { value: "top", label: "上" }, { value: "right", label: "右" }, { value: "bottom", label: "下" }, { value: "left", label: "左" },
];
export const DEFAULT_STROKE: Stroke = { color: "#000000", width: 1 };
const ALIGNS: readonly { value: StrokeAlign; label: string }[] = [{ value: "inside", label: "内側" }, { value: "center", label: "中央" }, { value: "outside", label: "外側" }];
const CAPS: readonly { value: StrokeCap; label: string }[] = [{ value: "butt", label: "平ら" }, { value: "round", label: "丸" }, { value: "square", label: "四角" }];
const JOINS: readonly { value: StrokeJoin; label: string }[] = [{ value: "miter", label: "尖り" }, { value: "round", label: "丸" }, { value: "bevel", label: "面取り" }];

// パスの線の端と角。どちらにも「丸」があるので、行の左に見出しを添えて見分ける。
export function StrokeShapeFields({ stroke, onChange }: { stroke: Stroke; onChange(next: Stroke): void }) {
  return <>
    <div className="labeled-segmented">
      <span className="field-label-text" aria-hidden="true">端</span>
      <Segmented<StrokeCap> label="線の端" value={stroke.cap ?? DEFAULT_STROKE_CAP} options={CAPS} onChange={(cap) => onChange({ ...stroke, cap })} />
    </div>
    <div className="labeled-segmented">
      <span className="field-label-text" aria-hidden="true">角</span>
      <Segmented<StrokeJoin> label="線の角" value={stroke.join ?? DEFAULT_STROKE_JOIN} options={JOINS} onChange={(join) => onChange({ ...stroke, join })} />
    </div>
  </>;
}
/** 破線に切り換えたときに始める線と隙間の長さ（px）。 */
export const DEFAULT_STROKE_DASH: readonly number[] = [4, 2];
type DashMode = "solid" | "dashed";
const DASH_MODES: readonly { value: DashMode; label: string }[] = [{ value: "solid", label: "実線" }, { value: "dashed", label: "破線" }];

// 線を持っているか。全辺の線か、いずれかの辺の線があれば持っているとみなす。
export function hasStroke(style: ShapeStyle | BoxStyle): boolean {
  return style.stroke !== null || ("border" in style && Object.keys(style.border).length > 0);
}

// 線の色と太さ。矩形とフレームは、全辺・上・右・下・左を切り換えて辺ごとの線を編集する。
// パスは端と角の形も選べる。開いたパスの線は中央だけなので、位置を選ばせない。
export function StrokeEditor({ style, onChange, binding, shape = false, open = false }: { style: ShapeStyle | BoxStyle; onChange(patch: StrokePatch): void; binding?: VariableBindings; shape?: boolean; open?: boolean }) {
  const border = "border" in style ? style.border : null;
  const [scope, setScope] = useState<StrokeScope>("all");
  const active: StrokeScope = border ? scope : "all";
  const edge = active === "all" ? style.stroke : border?.[active] ?? null;
  const current = edge ?? style.stroke ?? DEFAULT_STROKE;
  function update(next: Stroke | null) {
    if (active === "all") { onChange({ stroke: next }); return; }
    const updated: Border = { ...border };
    // 辺ごとの線は破線とグラデーションを持たないので、全辺の線から写すときも色と太さだけを残す。
    if (next) updated[active] = { color: solidColor(next.color), width: next.width } satisfies BorderEdge;
    else delete updated[active];
    onChange({ border: updated });
  }
  return <div className="stroke-editor">
    {border && <Segmented<StrokeScope> label="線を引く辺" value={active} options={SCOPES} onChange={setScope} />}
    {active !== "all" && <Checkbox label="この辺に線を引く" checked={edge !== null} onChange={(checked) => update(checked ? { ...current } : null)} />}
    {active === "all"
      ? <FillEditor fill={current.color} label="線の色の種類" kinds={SOLID_OR_GRADIENT_KINDS} onChange={(color) => update({ ...current, color: color as SolidOrGradient })} />
      : <ColorField label="色" value={solidColor(current.color)} fallback="#000000" onChange={(color) => update({ ...current, color })} />}
    {/* 変数から参照できるのは全辺の線の太さだけ。 */}
    <VariableBinding label="太さ" type="number" variables={binding?.variables} boundId={active === "all" ? binding?.refs?.strokeWidth : undefined}
      onBind={binding && active === "all" ? (id) => binding.onBind("strokeWidth", id) : undefined}>
      <NumberField className="is-wide-label" label="太さ" min="0" value={current.width} onCommit={(width) => update({ ...current, width })} />
    </VariableBinding>
    {active === "all" && !open && <Segmented<StrokeAlign> label="線の位置" value={style.stroke?.align ?? defaultStrokeAlign(shape ? "path" : "rectangle")} options={ALIGNS} onChange={(align) => update({ ...current, align })} />}
    {active === "all" && <StrokeDashFields stroke={current} onChange={update} />}
    {shape && <StrokeShapeFields stroke={current} onChange={update} />}
  </div>;
}

// 実線と破線の切り換えと、破線の線と隙間の長さ。3つ以上の長さを持つ線は最初の線と隙間を出し、欄を変えると2つの並びに置き換える。
export function StrokeDashFields({ stroke, onChange }: { stroke: Stroke; onChange(next: Stroke): void }) {
  // 破線だけを外した線。パスの端と角は残す。
  const { dash, ...solid } = stroke;
  const line = dash?.[0] ?? DEFAULT_STROKE_DASH[0];
  // 奇数個の並びは繰り返して使うので、1つだけなら隙間も同じ長さになる。
  const gap = dash ? dash[1 % dash.length] : DEFAULT_STROKE_DASH[1];
  return <>
    <Segmented<DashMode> label="線の種類" value={dash ? "dashed" : "solid"} options={DASH_MODES}
      onChange={(mode) => onChange(mode === "dashed" ? { ...solid, dash: [...DEFAULT_STROKE_DASH] } : solid)} />
    {dash && <div className="field-pair">
      <NumberField className="is-wide-label" label="線" min="0" value={line} onCommit={(next) => onChange({ ...solid, dash: [next, gap] })} />
      <NumberField className="is-wide-label" label="隙間" min="0" value={gap} onCommit={(next) => onChange({ ...solid, dash: [line, next] })} />
    </div>}
  </>;
}
