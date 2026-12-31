import { useMemo } from "react";

import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { missingCharacters } from "@/document/fontCharacters.ts";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { TextAppearance } from "@/pages/editor/components/molecules/TextAppearance";
import type { TextNode } from "@/document/types";
import type { VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";

// テキストの、本文と文字の見た目、文字色の節。
export function TextSections({ node, binding, ...props }: Pick<InspectorProps, "fontFamilies" | "fonts" | "onTextContent" | "onTextStyle" | "onTextMarkRange"> & { node: TextNode; binding?: VariableBindings }) {
  const missing = useMemo(() => missingCharacters(node, props.fonts), [node, props.fonts]);
  return <>
    <Section id="text" title="テキスト">
      <TextAppearance node={node} fontFamilies={props.fontFamilies} onTextContent={props.onTextContent} onTextStyle={props.onTextStyle} onTextMarkRange={props.onTextMarkRange} binding={binding} />
      {missing && <p className="missing-characters" role="status"><Icon name="alert" /><span>書体にない文字</span><span className="missing-characters-list">{missing}</span></p>}
    </Section>
    <Section id="textcolor" title="文字色">
      <Overridable paths={["style.color"]} label="文字色">
        <ColorField label="色" value={node.style.color} fallback="#222222" onChange={(color) => props.onTextStyle({ color })} />
      </Overridable>
    </Section>
  </>;
}
