import type { ReactNode } from "react";

import { AnnotationEditor } from "@/pages/editor/components/molecules/AnnotationEditor";
import { applyOverride } from "@/document/overrides.ts";
import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { CornerRadiiEditor } from "@/pages/editor/components/molecules/CornerRadiiEditor/CornerRadiiEditor";
import { Field } from "@/pages/editor/components/atoms/Field";
import { FillEditor } from "@/pages/editor/components/molecules/FillEditor";
import { FontPickerField } from "@/pages/editor/components/molecules/FontPicker";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { IconPickerField } from "@/pages/editor/components/molecules/IconPicker";
import type { OverrideTarget } from "@/pages/editor/components/molecules/InstanceOverrides/InstanceOverrides";
import { PaddingFields } from "@/pages/editor/components/molecules/FrameLayoutEditor";
import { SectionHeader } from "@/pages/editor/components/molecules/SectionHeader";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import { StrokeDashFields } from "@/pages/editor/components/molecules/StrokeEditor";
import { StrokeShapeFields } from "@/pages/editor/components/molecules/StrokeEditor";
import { uniformPadding } from "@/document/padding.ts";
import { WEIGHT_OPTIONS } from "@/pages/editor/components/molecules/TextStyleEditor";
import type { Color, CornerRadii, Fill, InstanceOverride, Padding, Stroke } from "@/document/types";
import { EDITOR_OVERRIDE_KEYS, editorNodeValue, type EditorOverrideKey, editorOverridePatch, editorOverridePath, isEditorOverridden } from "@/pages/editor/components/molecules/InstanceOverrides/editorOverride";

type Key = EditorOverrideKey;

/** 定義の要素（入れ子のインスタンスから受けた上書きを含む）での属性の値。 */
export function definitionValue(target: OverrideTarget, key: Key): unknown {
  return editorNodeValue(applyOverride(target.node, target.inner), key);
}

const ALIGNS = [{ value: "left", label: "左" }, { value: "center", label: "中央" }, { value: "right", label: "右" }] as const;
const LAYOUT_MODES = [{ value: "none", label: "なし" }, { value: "vertical", label: "縦" }, { value: "horizontal", label: "横" }] as const;
const ALIGN_ITEMS = [{ value: "start", label: "始点" }, { value: "center", label: "中央" }, { value: "end", label: "終点" }] as const;
const JUSTIFY = [{ value: "start", label: "始点" }, { value: "center", label: "中央" }, { value: "end", label: "終点" }, { value: "space-between", label: "均等" }] as const;
const parse = (raw: string) => raw.trim() === "" ? NaN : Number(raw);

interface OverrideEditorProps {
  target: OverrideTarget;
  override?: InstanceOverride;
  fontFamilies?: readonly string[];
  recentIcons?: readonly string[];
  onUseIcon?(name: string): void;
  onSet(patch: InstanceOverride): void;
  /** 属性ごとの上書きを外す。`paths` は上書きの差分の属性パス。 */
  onReset(paths: string[]): void;
}

// 上書きの画面の中身。要素の種類で上書きできる属性だけを、普段のプロパティと同じ節と並びで出す。
// 上書きしていない属性は定義の値を薄く出し、上書きした属性は濃く出して右に戻すを置く。表示・非表示と画像の差し替えはここでは扱わない。
export function OverrideEditor({ target, override = {}, fontFamilies = [], recentIcons, onUseIcon, onSet, onReset }: OverrideEditorProps) {
  const allowed = new Set<Key>(EDITOR_OVERRIDE_KEYS[target.node.type]);
  const has = (key: Key) => allowed.has(key);
  // 欄には、定義に上書きを重ねた結果の値を出す（属性ごとに重なる上書きも見えている値でそろえる）。
  const applied = applyOverride(applyOverride(target.node, target.inner), override);
  const value = <T,>(key: Key) => editorNodeValue(applied, key) as T;
  const set = (key: Key, next: unknown) => onSet(editorOverridePatch(target.node, key, next));
  // 1つの属性の欄。上書きしているときだけ右に戻すを置く。
  const slot = (key: Key, label: string, control: ReactNode) => {
    const overridden = isEditorOverridden(override, key);
    return <div key={key} className={`override-field${overridden ? " is-overridden" : " is-definition"}`}>
      <div className="override-control">{control}</div>
      {overridden && <IconButton icon="reset" label={`${label}の上書きを戻す`} onClick={() => onReset([editorOverridePath(key)])} />}
    </div>;
  };
  const number = (key: Key, label: string, className = "is-wide-label") => slot(key, label,
    <Field key={`${key}:${value(key)}`} className={className} label={label} type="number" step="any" value={String(value<number>(key))}
      onCommit={(raw) => { const next = parse(raw); if (Number.isFinite(next) && next !== value(key)) set(key, next); }} />);
  const sections: { id: string; title: string; fields: ReactNode[] }[] = [];
  if (has("annotation")) {
    // 注記は見出しの直下に置く。null の上書きは定義の注記を外すので、欄は空で出す。定義と同じ本文に戻したら上書きを外す。
    const definition = (definitionValue(target, "annotation") ?? null) as string | null;
    const shown = value<string | undefined>("annotation") ?? null;
    sections.push({ id: "annotation", title: "注記", fields: [slot("annotation", "注記",
      <AnnotationEditor key={`annotation:${shown}`} annotation={shown} onCommit={(next) => {
        if (next === definition) onReset([editorOverridePath("annotation")]);
        else set("annotation", next);
      }} />)] });
  }
  if (has("content")) sections.push({ id: "content", title: "文言", fields: [slot("content", "文言",
    <Field key={`content:${value("content")}`} className="is-wide-label" label="文言" value={value<string>("content")} onCommit={(raw) => { if (raw !== value("content")) set("content", raw); }} />)] });
  if (has("fontSize")) sections.push({ id: "text", title: "テキスト", fields: [
    slot("fontFamily", "書体", <FontPickerField label="書体" value={value("fontFamily")} families={fontFamilies} onChange={(fontFamily) => set("fontFamily", fontFamily)} />),
    <div key="size-weight" className="field-pair">
      {number("fontSize", "サイズ", "is-wider-label")}
      {slot("fontWeight", "太さ", <SelectField className="is-wide-label" label="太さ" value={String(value("fontWeight"))} options={WEIGHT_OPTIONS} onChange={(weight) => set("fontWeight", Number(weight))} />)}
    </div>,
    <div key="line" className="field-pair">{number("lineHeight", "行高")}{number("letterSpacing", "字間")}</div>,
    slot("textAlign", "揃え", <Segmented label="揃え" value={value<"left" | "center" | "right">("textAlign")} options={ALIGNS} onChange={(textAlign) => set("textAlign", textAlign)} />),
  ] });
  if (has("icon")) sections.push({ id: "icon", title: "アイコン", fields: [slot("icon", "アイコン",
    <IconPickerField icon={value<string>("icon")} recent={recentIcons} onPick={(icon) => { onUseIcon?.(icon); if (icon !== value("icon")) set("icon", icon); }} />)] });
  if (has("layoutMode")) sections.push({ id: "layout", title: "自動レイアウト", fields: [
    slot("layoutMode", "並べ方", <Segmented label="並べ方" value={value<"none" | "vertical" | "horizontal">("layoutMode")} options={LAYOUT_MODES} onChange={(layoutMode) => set("layoutMode", layoutMode)} />),
    number("gap", "間隔"),
    slot("padding", "余白", <PaddingFields key={`padding:${JSON.stringify(value("padding"))}`} padding={value<Padding>("padding")}
      onChange={(padding) => set("padding", typeof padding === "number" ? uniformPadding(padding) : padding)} />),
    slot("alignItems", "揃え", <Segmented label="揃え" value={value<"start" | "center" | "end">("alignItems")} options={ALIGN_ITEMS} onChange={(alignItems) => set("alignItems", alignItems)} />),
    slot("justifyContent", "配置", <SelectField label="配置" className="is-wide-label" value={value<string>("justifyContent")} options={JUSTIFY} onChange={(justifyContent) => set("justifyContent", justifyContent)} />),
  ] });
  if (has("color")) sections.push({ id: "color", title: target.node.type === "text" ? "文字色" : "色", fields: [slot("color", "色",
    <ColorField label="色" value={value<Color>("color")} fallback="#222222" onChange={(color) => set("color", color)} />)] });
  if (has("fill")) {
    const fill = value<Fill>("fill");
    sections.push({ id: "fill", title: "塗り", fields: [slot("fill", "塗り", fill === null
      ? <IconButton icon="plus" label="塗りを上書き" onClick={() => set("fill", "#d9d9d9")} />
      : <FillEditor fill={fill} onChange={(next) => set("fill", next)} />)] });
  }
  if (has("stroke")) {
    const stroke = value<Stroke | null>("stroke");
    sections.push({ id: "stroke", title: "線", fields: [slot("stroke", "線", stroke === null
      ? <IconButton icon="plus" label="線を上書き" onClick={() => set("stroke", { color: "#000000", width: 1 })} />
      : <div className="override-stroke">
        <ColorField label="色" value={stroke.color} fallback="#000000" onChange={(color) => set("stroke", { ...stroke, color })} />
        <Field key={`stroke:${stroke.width}`} className="is-wide-label" label="太さ" type="number" min="0" step="any" value={String(stroke.width)}
          onCommit={(raw) => { const width = parse(raw); if (Number.isFinite(width) && width >= 0 && width !== stroke.width) set("stroke", { ...stroke, width }); }} />
        <StrokeDashFields stroke={stroke} onChange={(next) => set("stroke", next)} />
        {target.node.type === "path" && <StrokeShapeFields stroke={stroke} onChange={(next) => set("stroke", next)} />}
      </div>)] });
  }
  if (has("cornerRadii")) sections.push({ id: "corners", title: "角丸", fields: [slot("cornerRadii", "角丸",
    <CornerRadiiEditor key={JSON.stringify(value("cornerRadii"))} radii={value<CornerRadii>("cornerRadii")} onChange={(cornerRadii) => set("cornerRadii", cornerRadii)} />)] });
  sections.push({ id: "size", title: "サイズと不透明度", fields: [
    <div key="size" className="field-pair">{number("width", "W", "")}{number("height", "H", "")}</div>,
    slot("opacity", "不透明度", <Field key={`opacity:${value("opacity")}`} className="is-wider-label" label="不透明度" type="number" min="0" max="100" step="any"
      value={String(value<number>("opacity") * 100)} onCommit={(raw) => { const next = parse(raw) / 100; if (next >= 0 && next <= 1 && next !== value("opacity")) set("opacity", next); }} />),
  ] });
  return <>{sections.map((section) => <section key={section.id} className="inspector-section" aria-labelledby={`override-${section.id}`}>
    <SectionHeader id={`override-${section.id}`} title={section.title} />
    {section.fields}
  </section>)}</>;
}
