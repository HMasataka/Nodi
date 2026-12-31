import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { useMemo } from "react";
import { FillEditor, SOLID_OR_GRADIENT_KINDS } from "@/pages/editor/components/molecules/FillEditor";

import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { missingCharacters } from "@/document/fontCharacters.ts";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import { TextAppearance } from "@/pages/editor/components/molecules/TextAppearance";
import type { VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";
import type { SolidOrGradient, TextNode } from "@/document/types";

// テキストの、本文と文字の見た目、文字色と縁取りの節。
export function TextSections({ node, binding, ...props }: Pick<InspectorProps, "fontFamilies" | "fonts" | "onTextContent" | "onTextStyle" | "onTextMarkRange" | "textStyles" | "onApplyTextStyle" | "onCreateTextStyle"> & { node: TextNode; binding?: VariableBindings }) {
  const missing = useMemo(() => missingCharacters(node, props.fonts), [node, props.fonts]);
  const { stroke } = node.style;
  return <>
    <Section id="text" title="テキスト">
      {props.onApplyTextStyle && <Overridable paths={["textStyle"]}>
        <div className="text-style-use">
          <SelectField<string> className="is-wide-label" label={OVERRIDE_LABELS.textStyle} value={node.textStyle?.id ?? ""} options={[{ value: "", label: "なし" }, ...(props.textStyles ?? []).map(({ id, name }) => ({ value: id, label: name }))]}
            onChange={(id) => props.onApplyTextStyle?.(id || null)} />
          {node.textStyle?.changed
            ? <IconButton size="small" icon="reset" label="文字スタイルの値に戻す" onClick={() => props.onApplyTextStyle?.(node.textStyle!.id)} />
            : props.onCreateTextStyle && !node.textStyle && <IconButton size="small" icon="plus" label="今の書式から文字スタイルを作る" onClick={props.onCreateTextStyle} />}
        </div>
      </Overridable>}
      <TextAppearance node={node} fontFamilies={props.fontFamilies} onTextContent={props.onTextContent} onTextStyle={props.onTextStyle} onTextMarkRange={props.onTextMarkRange} binding={binding} />
      {missing && <p className="missing-characters" role="status"><Icon name="alert" /><span>書体にない文字</span><span className="missing-characters-list">{missing}</span></p>}
    </Section>
    <Section id="textcolor" title="文字色">
      <Overridable paths={["style.color"]} label="文字色">
        <FillEditor fill={node.style.color} label="文字色の種類" kinds={SOLID_OR_GRADIENT_KINDS} onChange={(color) => props.onTextStyle({ color: color as SolidOrGradient })} />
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
