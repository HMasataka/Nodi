import { useState } from "react";

import type { Border, BoxStyle, Color, ShapeStyle, Stroke, StrokeCap, StrokeJoin } from "@/document/types.ts";
import { DEFAULT_STROKE_CAP, DEFAULT_STROKE_JOIN } from "@/document/stroke.ts";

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

// 線を持っているか。全辺の線か、いずれかの辺の線があれば持っているとみなす。
export function hasStroke(style: ShapeStyle | BoxStyle): boolean {
  return style.stroke !== null || ("border" in style && Object.keys(style.border).length > 0);
}

function parseWidth(raw: string): number {
  return raw.trim() === "" ? NaN : Number(raw);
}

// 線の色と太さ。矩形とフレームは、全辺・上・右・下・左を切り換えて辺ごとの線を編集する。辺ごとの線は角丸が 0 のときだけ使える。
// パスは閉じた内側線ではないので、端と角の形も選べる。
export function StrokeEditor({ style, onChange, binding, shape = false }: { style: ShapeStyle | BoxStyle; onChange(patch: StrokePatch): void; binding?: VariableBindings; shape?: boolean }) {
  const border = "border" in style ? style.border : null;
  const rounded = "cornerRadii" in style && Object.values(style.cornerRadii).some((radius) => radius !== 0);
  const [scope, setScope] = useState<StrokeScope>("all");
  const active: StrokeScope = border && !rounded ? scope : "all";
  const edge = active === "all" ? style.stroke : border?.[active] ?? null;
  const current = edge ?? style.stroke ?? DEFAULT_STROKE;
  function update(next: Stroke | null) {
    if (active === "all") { onChange({ stroke: next }); return; }
    const updated: Border = { ...border };
    if (next) updated[active] = next;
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
    {shape && <StrokeShapeFields stroke={current} onChange={update} />}
  </div>;
}
