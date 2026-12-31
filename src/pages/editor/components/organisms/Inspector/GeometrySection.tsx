import { Checkbox } from "@/pages/editor/components/atoms/Checkbox";
import { GeometryEditor } from "@/pages/editor/components/molecules/GeometryEditor";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import { SizeConstraintEditor } from "@/pages/editor/components/molecules/SizeConstraintEditor";
import { BLEND_MODES, type BlendMode, type DocumentNode, type Geometry, type PinnedEdge } from "@/document/types";

const BLEND_LABELS: Record<BlendMode, string> = { multiply: "乗算", screen: "スクリーン", overlay: "オーバーレイ", darken: "比較（暗）", lighten: "比較（明）" };
const BLEND_OPTIONS = [{ value: "normal" as const, label: "通常" }, ...BLEND_MODES.map((mode) => ({ value: mode, label: BLEND_LABELS[mode] }))];

// 位置と大きさ、並びから外すか、回転・不透明度・描画モード・傾斜・反転の節。
export function GeometrySection({ node, shown, shownSize, inAutoLayout, ...props }: Pick<InspectorProps, "onGeometry" | "onSizeConstraint" | "onLayoutPositioning" | "onPinnedEdge" | "pinnable" | "onRotation" | "onSkew" | "onOpacity" | "onBlendMode" | "onFlip">
  & { node: DocumentNode; shown: Geometry; shownSize?: Geometry; inAutoLayout?: boolean }) {
  return <Section id="geometry" title="位置とサイズ">
    <GeometryEditor node={{ ...node, ...shown }} onChange={(geometry) => props.onGeometry(geometry, shown)} />
    <SizeConstraintEditor node={node} onChange={(axis, patch) => props.onSizeConstraint(axis, patch, shownSize)} />
    {inAutoLayout && props.onLayoutPositioning && <Overridable paths={["layoutPositioning"]}>
      <Checkbox label={`${OVERRIDE_LABELS.layoutPositioning}（並びから外す）`} checked={node.layoutPositioning === "absolute"}
        onChange={(checked) => props.onLayoutPositioning?.(checked ? "absolute" : "auto", shownSize)} />
    </Overridable>}
    {props.pinnable && <SelectField<PinnedEdge | ""> label="固定" value={node.pinnedEdge ?? ""}
      options={[{ value: "", label: "なし" }, { value: "top", label: "画面の上端" }, { value: "bottom", label: "画面の下端" }]}
      onChange={(edge) => props.onPinnedEdge?.(edge === "" ? null : edge)} />}
    <div className="field-pair">
      <Overridable paths={["rotation"]}>
        <NumberField className="is-wide-label" label={OVERRIDE_LABELS.rotation} value={node.rotation} onCommit={props.onRotation} />
      </Overridable>
      <Overridable paths={["opacity"]}>
        <NumberField className="is-wider-label" label={OVERRIDE_LABELS.opacity} percent range={{ min: 0, max: 100 }} value={node.opacity} onCommit={props.onOpacity} />
      </Overridable>
    </div>
    {props.onSkew && <div className="field-pair">
      <Overridable paths={["skewX"]}>
        <NumberField className="is-wider-label" label={OVERRIDE_LABELS.skewX} value={node.skewX ?? 0} onCommit={(skewX) => props.onSkew?.({ skewX })} />
      </Overridable>
      <Overridable paths={["skewY"]}>
        <NumberField className="is-wider-label" label={OVERRIDE_LABELS.skewY} value={node.skewY ?? 0} onCommit={(skewY) => props.onSkew?.({ skewY })} />
      </Overridable>
    </div>}
    <Overridable paths={["blendMode"]}>
      <SelectField<BlendMode | "normal"> label={OVERRIDE_LABELS.blendMode} value={node.blendMode ?? "normal"} options={BLEND_OPTIONS} onChange={props.onBlendMode} />
    </Overridable>
    {props.onFlip && <div className="field-pair">
      <Overridable paths={["flipX"]}>
        <button type="button" className="flip-toggle" aria-pressed={Boolean(node.flipX)} onClick={() => props.onFlip?.("x")}>
          <Icon name="flipHorizontal" />{OVERRIDE_LABELS.flipX}
        </button>
      </Overridable>
      <Overridable paths={["flipY"]}>
        <button type="button" className="flip-toggle" aria-pressed={Boolean(node.flipY)} onClick={() => props.onFlip?.("y")}>
          <Icon name="flipVertical" />{OVERRIDE_LABELS.flipY}
        </button>
      </Overridable>
    </div>}
  </Section>;
}
