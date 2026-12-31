import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { useMemo } from "react";
import { FillEditor, type FillKind } from "@/pages/editor/components/molecules/FillEditor";

import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { missingCharacters } from "@/document/fontCharacters.ts";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { TextAppearance } from "@/pages/editor/components/molecules/TextAppearance";
import type { VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";
import type { TextColor, TextNode } from "@/document/types";

const TEXT_KINDS: readonly FillKind[] = ["solid", "linear", "radial"];

// テキストの、本文と文字の見た目、文字色と縁取りの節。
export function TextSections({ node, binding, ...props }: Pick<InspectorProps, "fontFamilies" | "fonts" | "onTextContent" | "onTextStyle" | "onTextMarkRange"> & { node: TextNode; binding?: VariableBindings }) {
  const missing = useMemo(() => missingCharacters(node, props.fonts), [node, props.fonts]);
  const { stroke } = node.style;
  return <>
    <Section id="text" title="テキスト">
      <TextAppearance node={node} fontFamilies={props.fontFamilies} onTextContent={props.onTextContent} onTextStyle={props.onTextStyle} onTextMarkRange={props.onTextMarkRange} binding={binding} />
      {missing && <p className="missing-characters" role="status"><Icon name="alert" /><span>書体にない文字</span><span className="missing-characters-list">{missing}</span></p>}
    </Section>
    <Section id="textcolor" title="文字色">
      <Overridable paths={["style.color"]} label="文字色">
        <FillEditor fill={node.style.color} kinds={TEXT_KINDS} onChange={(color) => props.onTextStyle({ color: color as TextColor })} />
      </Overridable>
    </Section>
    <Section id="stroke" title={OVERRIDE_LABELS["style.stroke"]} action={stroke
      ? { kind: "remove", label: "線を外す", onClick: () => props.onTextStyle({ stroke: null }) }
      : { kind: "add", label: "線を追加", onClick: () => props.onTextStyle({ stroke: { color: "#000000", width: 1 } }) }}>
      <Overridable paths={["style.stroke"]}>
        {stroke && <>
          <ColorField label="色" value={stroke.color} fallback="#000000" onChange={(color) => props.onTextStyle({ stroke: { ...stroke, color } })} />
          <NumberField className="is-wide-label" label="太さ" min="0" value={stroke.width} onCommit={(width) => props.onTextStyle({ stroke: { ...stroke, width } })} />
        </>}
      </Overridable>
    </Section>
  </>;
}
