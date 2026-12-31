import { FrameLayoutEditor } from "@/pages/editor/components/molecules/FrameLayoutEditor";
import type { FrameNode } from "@/document/types";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { RepeatSection } from "@/pages/editor/components/organisms/Inspector/RepeatSection.tsx";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";

// フレームの、中の要素の並べ方とテーマの節。
export function FrameSections({ node, spacingTokens = [], ...props }: Pick<InspectorProps, "spacingTokens" | "onFrameLayout" | "onFrameStyle" | "themes" | "inheritedTheme" | "onFrameTheme" | "components" | "onRepeat" | "onExpandRepeat" | "override"> & { node: FrameNode }) {
  return <>
    <Section id="layout" title="自動レイアウト">
      <Overridable paths={["layoutMode", "padding", "paddingRef", "gap", "gapRef", "layoutWrap", "rowGap", "gridColumns", "gridRowHeight", "alignItems", "justifyContent", "clipContent"]} label="自動レイアウト">
        <FrameLayoutEditor node={node} tokens={spacingTokens} onChange={props.onFrameLayout} onClipContent={(clipContent) => props.onFrameStyle({ clipContent })} />
      </Overridable>
    </Section>
    {!props.override && <RepeatSection {...props} node={node} />}
    {props.themes && props.themes.length > 0 && <Section id="theme" title={OVERRIDE_LABELS.theme}>
      <Overridable paths={["theme"]}>
        <SelectField<string> label={OVERRIDE_LABELS.theme} value={node.theme ?? ""} onChange={(value) => props.onFrameTheme?.(value === "" ? null : value)}
          options={[{ value: "", label: `親に従う（${props.inheritedTheme ?? props.themes[0]}）` }, ...props.themes.map((theme) => ({ value: theme, label: theme }))]} />
      </Overridable>
    </Section>}
  </>;
}
