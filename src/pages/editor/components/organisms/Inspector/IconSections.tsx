import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { IconPickerField } from "@/pages/editor/components/molecules/IconPicker";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { DEFAULT_ICON_STYLE, type IconNode } from "@/document/types";

// アイコンの、形と色の節。
export function IconSections({ node, ...props }: Pick<InspectorProps, "recentIcons" | "onUseIcon" | "onIcon"> & { node: IconNode }) {
  return <>
    <Section id="icon" title={OVERRIDE_LABELS.icon}>
      <Overridable paths={["icon"]}>
        <IconPickerField icon={node.icon} recent={props.recentIcons} onPick={(icon) => { props.onUseIcon?.(icon); props.onIcon?.({ icon }); }} />
      </Overridable>
      <Overridable paths={["style.strokeWidth"]}>
        <NumberField className="is-wider-label" label={OVERRIDE_LABELS["style.strokeWidth"]} range={{ above: 0 }} value={node.style.strokeWidth}
          onCommit={(strokeWidth) => props.onIcon?.({ strokeWidth })} />
      </Overridable>
    </Section>
    <Section id="iconcolor" title="色">
      <Overridable paths={["style.color"]}>
        <ColorField label="色" value={node.style.color} fallback={DEFAULT_ICON_STYLE.color} onChange={(color) => props.onIcon?.({ color })} />
      </Overridable>
    </Section>
  </>;
}
