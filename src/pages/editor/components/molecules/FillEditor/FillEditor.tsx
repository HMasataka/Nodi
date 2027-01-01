import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";

import { formatPercent } from "@/pages/editor/percent.ts";
import { type Color, type ConicFill, type Fill, type FillStop, type LinearFill, MIN_PATTERN_SPACING, type Paint, type PatternFill, type PatternKind, type RadialFill } from "@/document/types.ts";
import { DEFAULT_CONIC_FILL, DEFAULT_LINEAR_FILL, DEFAULT_PATTERN_FILL, DEFAULT_RADIAL_FILL, fillOf, fillPaints, gradientOf } from "@/document/fill.ts";

import { Checkbox } from "@/pages/editor/components/atoms/Checkbox";
import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { commitEditingField } from "@/pages/editor/editingField.ts";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { useColorResolver } from "@/pages/editor/colorContext.ts";

/** 線と文字の色で選べる種類。 */
export const SOLID_OR_GRADIENT_KINDS: readonly FillKind[] = ["solid", "linear", "radial"];
export type FillKind = "solid" | "linear" | "radial" | "conic" | "pattern";
type Gradient = LinearFill | RadialFill | ConicFill;

const KINDS: readonly { value: FillKind; label: string }[] = [{ value: "solid", label: "単色" }, { value: "linear", label: "線形" }, { value: "radial", label: "放射状" }, { value: "conic", label: "円錐" }, { value: "pattern", label: "模様" }];
const PATTERNS: readonly { value: PatternKind; label: string }[] = [{ value: "lines", label: "線" }, { value: "grid", label: "格子" }, { value: "dots", label: "水玉" }];
const DEFAULT_GRADIENTS = { linear: DEFAULT_LINEAR_FILL, radial: DEFAULT_RADIAL_FILL, conic: DEFAULT_CONIC_FILL };
const clampUnit = (value: number) => Math.min(1, Math.max(0, value));

function patternOf(fill: Paint): PatternFill | null {
  return typeof fill === "object" && fill.type === "pattern" ? fill : null;
}

// 種類を切り換えたときの塗り。単色・グラデーションの最初の色・模様の色を、次の種類の色として引き継ぐ。
/** @internal */
export function switchFillKind(fill: Paint, kind: FillKind): Paint {
  const gradient = gradientOf(fill);
  const color = gradient?.stops[0].color ?? patternOf(fill)?.color ?? fill as Color;
  if (kind === "solid") return color;
  if (kind === "pattern") return patternOf(fill) ?? { ...DEFAULT_PATTERN_FILL, color };
  const stops = gradient?.stops.map((stop) => ({ ...stop })) ?? [{ position: 0, color }, { position: 1, color: "#000000" }];
  return { ...DEFAULT_GRADIENTS[kind], stops };
}

// 色の位置を足す。足した位置の色は、左隣の色の位置の色を引き継ぐ。足した色の位置の番号も返す。
/** @internal */
export function addStop(stops: readonly FillStop[], position: number): { stops: FillStop[]; index: number } {
  const at = clampUnit(position);
  const left = [...stops].reverse().find((stop) => stop.position <= at) ?? stops[0];
  const added = { position: at, color: left.color };
  const next = [...stops, added].sort((a, b) => a.position - b.position);
  return { stops: next, index: next.indexOf(added) };
}

// 色の位置を動かす。並べ直したあとの、動かした色の位置の番号も返す。
/** @internal */
export function moveStop(stops: readonly FillStop[], index: number, position: number): { stops: FillStop[]; index: number } {
  const moved = { ...stops[index], position: clampUnit(position) };
  const next = stops.map((stop, offset) => offset === index ? moved : stop).sort((a, b) => a.position - b.position);
  return { stops: next, index: next.indexOf(moved) };
}

function cssGradient(gradient: Gradient, resolve: (color: Color) => string): string {
  const stops = gradient.stops.map((stop) => `${resolve(stop.color)} ${formatPercent(stop.position)}%`).join(", ");
  return gradient.type === "radial" ? `radial-gradient(circle, ${stops})` : `linear-gradient(90deg, ${stops})`;
}

function PointFields({ label, point, onChange }: { label: string; point: { x: number; y: number }; onChange(point: { x: number; y: number }): void }) {
  return <div className="field-pair">
    {(["x", "y"] as const).map((axis) => <NumberField key={axis} className="is-wider-label" label={`${label} ${axis.toUpperCase()}`} percent range={{ min: 0, max: 100 }}
      value={point[axis]} onCommit={(value) => onChange({ ...point, [axis]: value })} />)}
  </div>;
}

// グラデーションの帯と、帯の下に並べた色の位置の札。帯を押すと色の位置を足し、札を押すと選び、ドラッグか矢印キーで動かす。
function GradientStops({ gradient, selected, onSelect, onChange }: { gradient: Gradient; selected: number; onSelect(index: number): void; onChange(stops: FillStop[], selected: number): void }) {
  const resolve = useColorResolver();
  const bar = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<{ pointerId: number; position: number } | null>(null);
  const ratioAt = (clientX: number) => {
    const rect = bar.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? clampUnit((clientX - rect.left) / rect.width) : 0;
  };
  const shown = dragging ? moveStop(gradient.stops, selected, dragging.position) : { stops: gradient.stops, index: selected };
  function finish(event: PointerEvent<HTMLButtonElement>) {
    if (!dragging || dragging.pointerId !== event.pointerId) return;
    setDragging(null);
    if (dragging.position !== gradient.stops[selected].position) onChange(shown.stops, shown.index);
  }
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = event.shiftKey ? 0.1 : 0.01;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const moved = moveStop(gradient.stops, index, gradient.stops[index].position + (event.key === "ArrowLeft" ? -step : step));
      onChange(moved.stops, moved.index);
    } else if ((event.key === "Delete" || event.key === "Backspace") && gradient.stops.length > 2) {
      event.preventDefault();
      onChange(gradient.stops.filter((_, offset) => offset !== index), Math.max(0, index - 1));
    }
  }
  return <div className="gradient-stops" onPointerDownCapture={commitEditingField}>
    <div ref={bar} className="gradient-bar" style={{ background: cssGradient({ ...gradient, stops: shown.stops }, resolve) }}
      onPointerDown={(event) => { const added = addStop(gradient.stops, ratioAt(event.clientX)); onChange(added.stops, added.index); }} />
    <div className="gradient-markers">
      {shown.stops.map((stop, index) => <button key={index} type="button" className={`gradient-marker${index === shown.index ? " is-selected" : ""}`}
        aria-label={`色の位置 ${formatPercent(stop.position)}%`} aria-pressed={index === shown.index}
        style={{ left: `clamp(0px, calc(${formatPercent(stop.position)}% - 6px), calc(100% - 12px))`, ...(index === shown.index ? {} : { background: resolve(stop.color) }) }}
        onPointerDown={(event) => {
          onSelect(index);
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging({ pointerId: event.pointerId, position: stop.position });
        }}
        onPointerMove={(event) => { if (dragging?.pointerId === event.pointerId) setDragging({ ...dragging, position: ratioAt(event.clientX) }); }}
        onPointerUp={finish} onPointerCancel={() => setDragging(null)} onKeyDown={(event) => onKeyDown(event, index)} />)}
    </div>
  </div>;
}

function PatternFields({ fill, onChange }: { fill: PatternFill; onChange(fill: PatternFill): void }) {
  return <>
    <Segmented<PatternKind> label="模様の種類" value={fill.pattern} options={PATTERNS} onChange={(pattern) => onChange({ ...fill, pattern })} />
    <div className="field-pair">
      <NumberField className="is-wide-label" label="間隔" range={{ min: MIN_PATTERN_SPACING }} value={fill.spacing} onCommit={(spacing) => onChange({ ...fill, spacing })} />
      <NumberField className="is-wide-label" label={fill.pattern === "dots" ? "直径" : "太さ"} range={{ above: 0 }} value={fill.size} onCommit={(size) => onChange({ ...fill, size })} />
    </div>
    <NumberField className="is-wide-label" label="角度" value={fill.angle} onCommit={(angle) => onChange({ ...fill, angle })} />
    <ColorField label="色" value={fill.color} fallback="#000000" onChange={(color) => onChange({ ...fill, color })} />
    <Checkbox label="下地" checked={fill.background !== null} onChange={(checked) => onChange({ ...fill, background: checked ? "#ffffff" : null })} />
    {fill.background !== null && <ColorField label="下地の色" value={fill.background} fallback="#ffffff" onChange={(background) => onChange({ ...fill, background })} />}
  </>;
}

// 重ねた塗りの一覧。前のものほど上に描く。塗りが1つなら見出しを出さず、節の見出しの−で外す。
export function FillListEditor({ fill, onChange }: { fill: Fill; onChange(fill: Fill): void }) {
  const paints = fillPaints(fill);
  const replace = (index: number, ...next: Paint[]) => paints.flatMap((paint, other) => other === index ? next : [paint]);
  function raise(index: number) {
    const next = [...paints];
    next.splice(index - 1, 2, paints[index], paints[index - 1]);
    onChange(fillOf(next));
  }
  return <div className="fill-list">
    {paints.map((paint, index) => <div key={index} className="effect">
      {paints.length > 1 && <div className="effect-heading">
        <span>塗り {index + 1}</span>
        <span className="effect-heading-actions">
          <IconButton size="small" icon="chevronUp" label={`塗り ${index + 1}を上へ`} disabled={index === 0} onClick={() => raise(index)} />
          <IconButton size="small" icon="minus" label={`塗り ${index + 1}を外す`} onClick={() => onChange(fillOf(replace(index)))} />
        </span>
      </div>}
      <FillEditor fill={paint} onChange={(next) => onChange(fillOf(replace(index, next)))} />
    </div>)}
  </div>;
}

// 塗りの中身。単色・線形・放射状・円錐・模様を切り換え、グラデーションでは色の位置と、始点と終点か中心と半径を編集する。使えない種類がある所では、`kinds` で選べる種類を絞る。
export function FillEditor({ fill, label = "塗りの種類", kinds, onChange }: { fill: Paint; label?: string; kinds?: readonly FillKind[]; onChange(fill: Paint): void }) {
  const gradient = gradientOf(fill);
  const pattern = patternOf(fill);
  const [selected, setSelected] = useState(0);
  const current = gradient ? Math.min(selected, gradient.stops.length - 1) : 0;
  function update(patch: Partial<LinearFill> | Partial<RadialFill> | Partial<ConicFill>) {
    if (gradient) onChange({ ...gradient, ...patch } as Gradient);
  }
  function updateStops(stops: FillStop[], index: number) {
    setSelected(index);
    update({ stops });
  }
  const stop = gradient?.stops[current];
  return <div className="fill-editor">
    <Segmented<FillKind> label={label} value={gradient?.type ?? pattern?.type ?? "solid"} options={kinds ? KINDS.filter(({ value }) => kinds.includes(value)) : KINDS} onChange={(kind) => { setSelected(0); onChange(switchFillKind(fill, kind)); }} />
    {pattern && <PatternFields fill={pattern} onChange={onChange} />}
    {!gradient && !pattern && <ColorField label="色" value={fill as Color} fallback="#ffffff" onChange={onChange} />}
    {gradient && stop && <>
      <GradientStops gradient={gradient} selected={current} onSelect={setSelected} onChange={updateStops} />
      <div className="gradient-stop-row">
        <NumberField className="is-wide-label" label="位置" percent range={{ min: 0, max: 100 }} value={stop.position}
          onCommit={(value) => { const moved = moveStop(gradient.stops, current, value); updateStops(moved.stops, moved.index); }} />
        <ColorField label="色" value={stop.color} fallback="#ffffff"
          onChange={(color) => update({ stops: gradient.stops.map((item, offset) => offset === current ? { ...item, color } : item) })} />
        <IconButton icon="trash" label="色の位置を削除" disabled={gradient.stops.length <= 2}
          onClick={() => updateStops(gradient.stops.filter((_, offset) => offset !== current), Math.max(0, current - 1))} />
      </div>
      {gradient.type === "linear" ? <>
        <PointFields label="始点" point={gradient.start} onChange={(start) => update({ start })} />
        <PointFields label="終点" point={gradient.end} onChange={(end) => update({ end })} />
      </> : <PointFields label="中心" point={gradient.center} onChange={(center) => update({ center })} />}
      {gradient.type === "conic" && <NumberField className="is-wide-label" label="角度" value={gradient.angle} onCommit={(angle) => update({ angle })} />}
      {gradient.type === "radial" && <NumberField className="is-wide-label" label="半径" percent range={{ above: 0, max: 100 }} value={gradient.radius} onCommit={(radius) => update({ radius })} />}
    </>}
  </div>;
}
