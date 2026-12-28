import { CornerRadiiEditor } from "@/pages/editor/components/molecules/CornerRadiiEditor/CornerRadiiEditor";
import { FillEditor } from "@/pages/editor/components/molecules/FillEditor";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import type { VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";
import { DEFAULT_STROKE, hasStroke, StrokeEditor } from "@/pages/editor/components/molecules/StrokeEditor";
import type { EllipseNode, FrameNode, PathNode, RectangleNode, RectangleStyle } from "@/document/types";

// 見た目の節。塗りと線は未設定なら＋で足し、設定済みなら−で外す。角丸は矩形とフレームだけが持つ。
export function AppearanceSections({ node, onStyle, binding }: { node: FrameNode | RectangleNode | EllipseNode | PathNode; onStyle(style: Partial<RectangleStyle>): void; binding?: VariableBindings }) {
  const style = node.style;
  const stroked = hasStroke(style);
  const defaultFill = node.type === "frame" ? "#ffffff" : "#d9d9d9";
  return <>
    <Section id="fill" title={OVERRIDE_LABELS["style.fill"]} action={style.fill === null
      ? { kind: "add", label: "塗りを追加", onClick: () => onStyle({ fill: defaultFill }) }
      : { kind: "remove", label: "塗りを外す", onClick: () => onStyle({ fill: null }) }}>
      <Overridable paths={["style.fill"]}>
        {style.fill !== null && <FillEditor fill={style.fill} onChange={(fill) => onStyle({ fill })} />}
      </Overridable>
    </Section>
    <Section id="stroke" title={OVERRIDE_LABELS["style.stroke"]} action={stroked
      ? { kind: "remove", label: "線を外す", onClick: () => onStyle("border" in style ? { stroke: null, border: {} } : { stroke: null }) }
      : { kind: "add", label: "線を追加", onClick: () => onStyle({ stroke: { ...DEFAULT_STROKE } }) }}>
      <Overridable paths={["style.stroke", "style.border", "variableRefs.strokeWidth"]}>
        {stroked && <StrokeEditor style={style} onChange={onStyle} binding={binding} shape={node.type === "path"} />}
      </Overridable>
    </Section>
    {"cornerRadii" in style && <Section id="corners" title={OVERRIDE_LABELS["style.cornerRadii"]}>
      <Overridable paths={["style.cornerRadii", "variableRefs.cornerRadius"]}>
        <CornerRadiiEditor radii={style.cornerRadii} onChange={(cornerRadii) => onStyle({ cornerRadii })} binding={binding} />
      </Overridable>
    </Section>}
  </>;
}
