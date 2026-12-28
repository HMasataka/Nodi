import { CornerRadiiEditor } from "@/pages/editor/components/molecules/CornerRadiiEditor/CornerRadiiEditor";
import type { ImageNode } from "@/document/types";
import { ImageStyleEditor } from "@/pages/editor/components/molecules/ImageStyleEditor";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import type { VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";

// 画像の、画像と切り抜きの節、角丸の節。色調整は下位の画面で開く。
export function ImageSections({ node, binding, onOpenAdjustments, ...props }: Pick<InspectorProps, "onImageStyle"> & { node: ImageNode; binding?: VariableBindings; onOpenAdjustments(): void }) {
  return <>
    <Section id="image" title={OVERRIDE_LABELS.source}>
      <Overridable paths={["source", "style.fit", "style.focalPoint", "style.filters"]}>
        <ImageStyleEditor node={node} onChange={props.onImageStyle} onOpenAdjustments={onOpenAdjustments} />
      </Overridable>
    </Section>
    <Section id="corners" title={OVERRIDE_LABELS["style.cornerRadii"]}>
      <Overridable paths={["style.cornerRadii", "variableRefs.cornerRadius"]}>
        <CornerRadiiEditor radii={node.style.cornerRadii} onChange={(cornerRadii) => props.onImageStyle({ cornerRadii })} binding={binding} />
      </Overridable>
    </Section>
  </>;
}
