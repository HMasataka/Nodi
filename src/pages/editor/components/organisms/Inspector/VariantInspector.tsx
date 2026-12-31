import { type ReactNode, useState } from "react";

import { Icon } from "@/pages/editor/components/atoms/Icon";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { variantLabel } from "@/document/instances.ts";
import { applyOverride, layerOverrides } from "@/document/overrides.ts";
import type { InspectorProps, VariantEditing } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { InstanceOverrides, overrideTargetOf } from "@/pages/editor/components/molecules/InstanceOverrides";

/**
 * アセットで選んだ組み合わせのプロパティ。「差分」の節に定義の要素（ルートを含む）を並べ、
 * 行を押すとインスタンスの上書きと同じ画面でこの組み合わせの差分を編集する。
 */
export function VariantInspector({ component, variant, components, overrideActions, renderOverride }: VariantEditing & {
  /** 上書きの状態のプロパティを描く。 */
  renderOverride(props: Partial<InspectorProps> & Required<Pick<InspectorProps, "selected" | "override">>): ReactNode;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const name = variantLabel(component.properties, variant.values);
  const target = openKey ? overrideTargetOf(component.node, components, openKey) : undefined;
  if (target) {
    // 差分は、インスタンスの上書きと同じく、ふだんのプロパティを上書きの状態で開いて編集する。見出しの上の行は組み合わせの名前。
    const override = variant.overrides[target.key];
    const node = applyOverride(target.node, layerOverrides(target.inner, override));
    const { onResetAll, onReset, ...handlers } = overrideActions(target.key, node);
    return renderOverride({ ...handlers, selected: node,
      override: { instanceName: name, node, override, inAutoLayout: target.inAutoLayout, onBack: () => setOpenKey(null), onResetAll, onReset } });
  }
  return <aside className="sidebar inspector" aria-label="プロパティ">
    <div className="properties">
      <div className="inspector-heading">
        <div className="inspector-title">
          <span className="inspector-kind"><Icon name="component" />組み合わせ</span>
          <span className="inspector-note-title">{name}</span>
        </div>
      </div>
      <Section id="component" title="コンポーネント">
        <div className="link-row"><span>{component.name}</span><Icon name="component" /></div>
      </Section>
      <Section id="variant-overrides" title="差分">
        <InstanceOverrides node={component.node} overrides={variant.overrides} components={components} includeRoot onOpen={setOpenKey} />
      </Section>
    </div>
  </aside>;
}
