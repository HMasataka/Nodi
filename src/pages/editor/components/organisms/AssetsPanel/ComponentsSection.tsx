import { Fragment, useEffect, useRef, useState } from "react";

import { AssetHeader } from "@/pages/editor/components/organisms/AssetsPanel/AssetHeader.tsx";
import type { ComponentDefinition } from "@/document/types";
import { definitionFrames } from "@/document/instances.ts";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { AssetRow, rowMenuEntries } from "@/pages/editor/components/molecules/AssetRow";
import { ComponentVariants, type ComponentVariantsProps } from "@/pages/editor/components/organisms/AssetsPanel/ComponentVariants.tsx";

export interface ComponentsSectionProps extends Omit<ComponentVariantsProps, "component"> {
  components: ComponentDefinition[];
  /** インスタンスを選んでいるときの参照元。行を強調し、操作を出す。 */
  highlightedId: string | null;
  onPlaceInstance(componentId: string): void;
  onRename(componentId: string, name: string): void;
  onDuplicate(componentId: string): void;
  onRemove(componentId: string): void;
  /** 定義の中のフレームに slot の印を付け外しする。 */
  onSetSlot(componentId: string, nodeId: string, slot: boolean): void;
}

export function ComponentsSection({ components, highlightedId, onPlaceInstance, onRename, onDuplicate, onRemove, onSetSlot, ...variants }: ComponentsSectionProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const highlightedRef = useRef<HTMLDivElement | null>(null);
  const activeId = highlightedId ?? variants.selectedVariant?.componentId ?? selectedId;

  useEffect(() => {
    if (highlightedId) highlightedRef.current?.scrollIntoView({ block: "nearest" });
  }, [highlightedId]);

  return <section className="asset-section" aria-label="コンポーネント">
    <AssetHeader title="コンポーネント" count={components.length} />
    {components.map((component) => {
      const active = component.id === activeId;
      return <Fragment key={component.id}>
      <AssetRow ref={component.id === highlightedId ? highlightedRef : undefined} className="component-row" name={component.name} active={active}
        onSelect={() => setSelectedId(component.id)} rename={{ label: "コンポーネント名", onRename: (name) => onRename(component.id, name) }}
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
