import { useState } from "react";
import { PagesSection, type PagesSectionProps } from "@/pages/editor/components/organisms/LayersPanel/PagesSection.tsx";

import type { DocumentNode } from "@/document/types";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import type { LayerDirection } from "@/document/commands/index.ts";
import { LayerIcon } from "@/pages/editor/components/atoms/LayerIcon";
import { noteLabel } from "@/document/notes.ts";

// 行の左端の余白。深さごとに 16px ずつ字下げする。
/** @internal */
export function layerIndent(depth: number): number {
  return 8 + depth * 16;
}

interface LayersPanelProps {
  /** ページの一覧と操作。渡さなければページの節を出さない。 */
  pages?: PagesSectionProps;
  nodes: DocumentNode[];
  selectedId: string | null;
  selectedIds?: string[];
  onSelect(id: string, additive?: boolean): void;
  onReorder(id: string, direction: LayerDirection): void;
  /** 行の目のボタンで、その要素の表示を切り換える。 */
  onToggleVisible?(id: string): void;
  /** インスタンスの slot（定義の slot のフレーム）。インスタンスの行の下に slot の行を出す。 */
  slotsOf?(node: DocumentNode): { key: string; name: string }[];
  /** 要素の行を slot の行へドロップしたときに、その要素で slot の中身を差し替える。 */
  onFillSlot?(instanceId: string, key: string, nodeId: string): void;
}

const DRAG_TYPE = "application/x-nodi-node";

export function LayersPanel({ pages, nodes, selectedId, selectedIds = selectedId ? [selectedId] : [], onSelect, onReorder, onToggleVisible, slotsOf, onFillSlot }: LayersPanelProps) {
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  // インスタンスの slot の行。差し替えた中身はその下に普段の要素の行として並べ、差し替えていない slot には子を出さない。
  function renderSlots(instance: Extract<DocumentNode, { type: "instance" }>, depth: number): React.ReactNode {
    return (slotsOf?.(instance) ?? []).map(({ key, name }) => {
      const target = `${instance.id}:${key}`;
      const content = instance.slots?.[key];
      return <div key={target}>
        <div className={`layer-item slot-item${dropTarget === target ? " is-drop-target" : ""}`}
          onDragOver={(event) => { if (!onFillSlot || !event.dataTransfer.types.includes(DRAG_TYPE)) return; event.preventDefault(); setDropTarget(target); }}
          onDragLeave={() => setDropTarget((current) => current === target ? null : current)}
          onDrop={(event) => {
            event.preventDefault();
            setDropTarget(null);
            const id = event.dataTransfer.getData(DRAG_TYPE);
            if (id && id !== instance.id) onFillSlot?.(instance.id, key, id);
          }}>
          <div className="layer-row slot-row" style={{ paddingLeft: layerIndent(depth) }}>
            <Icon name="slot" className="layer-icon" />
            <span className="layer-name">{name}</span>
          </div>
        </div>
        {content && [...content].reverse().map((child) => renderLayer(child, content, depth + 1))}
      </div>;
    });
  }

  function renderLayer(node: DocumentNode, siblings: DocumentNode[], depth = 0): React.ReactNode {
    const index = siblings.findIndex((item) => item.id === node.id);
    // メモは本文の1行目を名前の代わりに出す。
    const label = node.type === "note" ? noteLabel(node) : node.name;
    return (
      <div key={node.id}>
        <div className="layer-item">
          <button type="button" className={`layer-row${selectedIds.includes(node.id) ? " is-selected" : ""}${node.visible ? "" : " is-hidden"}`}
            draggable={onFillSlot ? true : undefined} onDragStart={onFillSlot ? (event) => { event.dataTransfer.setData(DRAG_TYPE, node.id); event.dataTransfer.effectAllowed = "move"; } : undefined}
            style={{ paddingLeft: layerIndent(depth) }} aria-pressed={selectedIds.includes(node.id)}
            onClick={(event) => onSelect(node.id, event.shiftKey)}>
            <LayerIcon type={node.type} icon={node.type === "icon" ? node.icon : undefined} />
            <span className="layer-name">{label}</span>
            {node.type === "instance" && <span className="layer-badge">インスタンス</span>}
            {node.type === "frame" && node.repeat && <span className="layer-badge">繰り返し</span>}
            {("isMask" in node && node.isMask) && <span className="layer-badge">マスク</span>}
          </button>
          {/* 表示中の行は選んだときとホバーしたときだけ目を出し、隠した行は常に斜線の目を出す。 */}
          {onToggleVisible && <button type="button" className={`layer-visibility${node.visible ? "" : " is-hidden"}${selectedIds.includes(node.id) ? " is-selected" : ""}`}
            aria-label={node.visible ? `${label}を隠す` : `${label}を表示する`} title={node.visible ? "隠す" : "表示する"}
            onClick={() => onToggleVisible(node.id)}><Icon name={node.visible ? "eye" : "eyeOff"} /></button>}
          <button type="button" className="layer-order" aria-label={`${label}を前へ`} title="前へ" disabled={index === siblings.length - 1} onClick={() => onReorder(node.id, "forward")}><Icon name="chevronUp" /></button>
          <button type="button" className="layer-order" aria-label={`${label}を後ろへ`} title="後ろへ" disabled={index === 0} onClick={() => onReorder(node.id, "backward")}><Icon name="chevronDown" /></button>
        </div>
        {node.type === "frame" && [...node.children].reverse().map((child) => renderLayer(child, node.children, depth + 1))}
        {node.type === "instance" && renderSlots(node, depth + 1)}
      </div>
    );
  }

  return (
    <aside className="sidebar layers" aria-label="レイヤー">
      {pages && <PagesSection {...pages} />}
      {nodes.length === 0
        ? <p className="panel-empty">まだ要素がありません。<br />下の作成ツールで描いて始めましょう。</p>
        : <div className="layer-list">{[...nodes].reverse().map((node) => renderLayer(node, nodes))}</div>}
    </aside>
  );
}
