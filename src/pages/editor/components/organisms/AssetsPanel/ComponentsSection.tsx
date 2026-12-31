import { Fragment, useEffect, useRef, useState } from "react";

import { AssetHeader } from "@/pages/editor/components/organisms/AssetsPanel/AssetHeader.tsx";
import { definitionFrames } from "@/document/instances.ts";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { AssetRow, rowMenuEntries } from "@/pages/editor/components/molecules/AssetRow";
import type { ComponentDefinition, InstanceNode } from "@/document/types";
import { ComponentVariants, type ComponentVariantsProps } from "@/pages/editor/components/organisms/AssetsPanel/ComponentVariants.tsx";

export interface ComponentsSectionProps extends Omit<ComponentVariantsProps, "component"> {
  components: ComponentDefinition[];
  /** キャンバスで選んでいるインスタンス。参照元の行を選んだ状態にする。 */
  selectedInstance: Pick<InstanceNode, "id" | "componentRef"> | null;
  onPlaceInstance(componentId: string): void;
  onRename(componentId: string, name: string): void;
  onDuplicate(componentId: string): void;
  onRemove(componentId: string): void;
  /** 定義の中のフレームに slot の印を付け外しする。 */
  onSetSlot(componentId: string, nodeId: string, slot: boolean): void;
}

export function ComponentsSection({ components, selectedInstance, onPlaceInstance, onRename, onDuplicate, onRemove, onSetSlot, ...variants }: ComponentsSectionProps) {
  const [pressedId, setPressedId] = useState<string | null>(null);
  const sourceRef = useRef<HTMLDivElement | null>(null);
  const instanceId = selectedInstance?.id ?? null;
  const sourceId = selectedInstance?.componentRef ?? null;
  const { selectedVariant } = variants;
  // 行とキャンバスの選択は、最後に押したほうを優先する。別のインスタンスや組み合わせを選んだら、押した行を忘れる。
  const [previous, setPrevious] = useState({ instanceId, selectedVariant });
  if (previous.instanceId !== instanceId || previous.selectedVariant !== selectedVariant) {
    setPrevious({ instanceId, selectedVariant });
    if (instanceId || selectedVariant) setPressedId(null);
  }
  const activeId = pressedId ?? sourceId ?? selectedVariant?.componentId;

  useEffect(() => {
    if (instanceId) sourceRef.current?.scrollIntoView({ block: "nearest" });
  }, [instanceId]);

  return <section className="asset-section" aria-label="コンポーネント">
    <AssetHeader title="コンポーネント" count={components.length} />
    {components.map((component) => {
      const active = component.id === activeId;
      return <Fragment key={component.id}>
      <AssetRow ref={component.id === sourceId ? sourceRef : undefined} className="component-row" name={component.name} active={active}
        onSelect={() => setPressedId(component.id)} rename={{ label: "コンポーネント名", onRename: (name) => onRename(component.id, name) }}
        leading={<Icon name="component" />}
        actions={<IconButton size="small" icon="plus" label={`${component.name}をキャンバスに配置`} onClick={() => onPlaceInstance(component.id)} />}
        menu={(rename) => rowMenuEntries({ place: () => onPlaceInstance(component.id), rename,
          duplicate: () => onDuplicate(component.id), remove: () => onRemove(component.id) })} />
      {/* 選んだコンポーネントの行の下に定義の中のフレームを並べ、右端の切り換えで slot の印を付け外しする。 */}
      {active && definitionFrames(component.node).map(({ node, depth }) => <div key={node.id} className="asset-row definition-frame-row" style={{ paddingLeft: 8 + depth * 16 }}>
        <Icon name={node.slot ? "slot" : "frame"} />
        <span className="asset-row-name">{node.name}</span>
        <IconButton size="small" icon="slot" label={`${node.name}を slot にする`} pressed={node.slot === true} onClick={() => onSetSlot(component.id, node.id, !node.slot)} />
      </div>)}
      {active && <ComponentVariants {...variants} component={component} />}
      </Fragment>;
    })}
  </section>;
}
