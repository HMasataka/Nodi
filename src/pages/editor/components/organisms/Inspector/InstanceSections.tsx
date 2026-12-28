import { Button } from "@/pages/editor/components/atoms/Button";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import type { ComponentDefinition, InstanceNode } from "@/document/types";
import { definitionSlots, findVariant } from "@/document/instances.ts";
import { InstanceOverrides, VisibilityOverrides } from "@/pages/editor/components/molecules/InstanceOverrides";

// インスタンスの「組み合わせ」の節。属性ごとに、名前を見出しにした選ぶ欄を並べる。
// 選ぶと定義の無い組み合わせになる値は、選べなくする。
function VariantSelects({ definition, selection, onSelect }: { definition: ComponentDefinition; selection?: Record<string, string>; onSelect(values: Record<string, string>): void }) {
  const current = findVariant(definition.variants, selection)?.values ?? {};
  return <>{(definition.properties ?? []).map((property) => <SelectField<string> key={property.name} label={property.name} className="is-wide-label"
    value={current[property.name] ?? ""} onChange={(value) => onSelect({ [property.name]: value })}
    options={property.values.map((value) => ({ value, label: value, disabled: !findVariant(definition.variants, { ...current, [property.name]: value }) }))} />)}</>;
}

// インスタンスの、参照元・組み合わせ・上書き・slot・要素の表示の節。
export function InstanceSections({ node, componentNode, components, ...props }: Pick<InspectorProps, "componentName" | "componentNode" | "components" | "componentDefinition" | "onGoToDefinition" | "onDetach"
  | "onSelectVariant" | "onOverrideKey" | "onResetSlot" | "onSetOverride" | "onResetOverrideVisibility"> & { node: InstanceNode }) {
  return <>
    <Section id="component" title="コンポーネント">
      <button type="button" className="link-row" onClick={props.onGoToDefinition} title="アセットで参照元を表示">
        <span>{props.componentName ?? "参照元が見つかりません"}</span><Icon name="arrowRight" />
      </button>
      <Button onClick={props.onDetach}>切り離す</Button>
    </Section>
    {props.componentDefinition?.properties && props.componentDefinition.variants && <Section id="variant" title="組み合わせ">
      <VariantSelects definition={props.componentDefinition} selection={node.variant} onSelect={(values) => props.onSelectVariant?.(values)} />
    </Section>}
    {componentNode && <Section id="overrides" title="上書き">
      <InstanceOverrides node={componentNode} overrides={node.overrides} components={components} onOpen={(key) => props.onOverrideKey?.(key)} />
    </Section>}
    {/* slot ごとに名前を並べ、差し替えているときは戻す、差し替えていないときは「既定」の札を置く。 */}
    {componentNode && definitionSlots(componentNode).length > 0 && <Section id="slots" title="slot">
      <div className="override-rows">
        {definitionSlots(componentNode).map(({ key, name }) => <div key={key} className="slot-state-row">
          <Icon name="slot" />
          <span className="slot-state-name">{name}</span>
          {node.slots?.[key] ? <IconButton size="small" icon="reset" label={`${name}を既定の中身に戻す`} onClick={() => props.onResetSlot?.(key)} />
            : <span className="asset-tag">既定</span>}
        </div>)}
      </div>
    </Section>}
    {componentNode && componentNode.type === "frame" && componentNode.children.length > 0 && <Section id="visibility" title="要素の表示">
      <VisibilityOverrides node={componentNode} overrides={node.overrides} components={components} onSetOverride={props.onSetOverride}
        onResetVisibility={(childId) => props.onResetOverrideVisibility?.(childId)} />
    </Section>}
  </>;
}
