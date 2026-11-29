import type { DocumentNode } from "@/document/types";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import type { LayerDirection } from "@/document/commands/index.ts";
import { LayerIcon } from "@/pages/editor/components/atoms/LayerIcon";
import { noteLabel } from "@/document/notes.ts";

// 行の左端の余白。深さごとに 16px ずつ字下げする。
export function layerIndent(depth: number): number {
  return 8 + depth * 16;
}

interface LayersPanelProps {
  nodes: DocumentNode[];
  selectedId: string | null;
  selectedIds?: string[];
  onSelect(id: string, additive?: boolean): void;
  onReorder(id: string, direction: LayerDirection): void;
  /** 行の目のボタンで、その要素の表示を切り換える。 */
  onToggleVisible?(id: string): void;
}

export function LayersPanel({ nodes, selectedId, selectedIds = selectedId ? [selectedId] : [], onSelect, onReorder, onToggleVisible }: LayersPanelProps) {
  function renderLayer(node: DocumentNode, siblings: DocumentNode[], depth = 0): React.ReactNode {
    const index = siblings.findIndex((item) => item.id === node.id);
    // メモは本文の1行目を名前の代わりに出す。
    const label = node.type === "note" ? noteLabel(node) : node.name;
    return (
      <div key={node.id}>
        <div className="layer-item">
          <button type="button" className={`layer-row${selectedIds.includes(node.id) ? " is-selected" : ""}${node.visible ? "" : " is-hidden"}`}
            style={{ paddingLeft: layerIndent(depth) }} aria-pressed={selectedIds.includes(node.id)}
            onClick={(event) => onSelect(node.id, event.shiftKey)}>
            <LayerIcon type={node.type} />
            <span className="layer-name">{label}</span>
            {node.type === "instance" && <span className="layer-badge">インスタンス</span>}
            {("isMask" in node && node.isMask) && <span className="layer-badge">マスク</span>}
          </button>
          {/* 表示中の行は選んだときとホバーしたときだけ目を出し、隠した行は常に斜線の目を出す。 */}
          {onToggleVisible && <button type="button" className={`layer-visibility${node.visible ? "" : " is-hidden"}${selectedIds.includes(node.id) ? " is-selected" : ""}`}
            aria-label={node.visible ? `${label}を隠す` : `${label}を表示する`} title={node.visible ? "隠す" : "表示する"}
            onClick={() => onToggleVisible(node.id)}><Icon name={node.visible ? "eye" : "eyeOff"} /></button>}
          <button type="button" className="layer-order" aria-label={`${label}を前へ`} title="前へ" disabled={index === siblings.length - 1} onClick={() => onReorder(node.id, "forward")}>↑</button>
          <button type="button" className="layer-order" aria-label={`${label}を後ろへ`} title="後ろへ" disabled={index === 0} onClick={() => onReorder(node.id, "backward")}>↓</button>
        </div>
        {node.type === "frame" && [...node.children].reverse().map((child) => renderLayer(child, node.children, depth + 1))}
      </div>
    );
  }

  return (
    <aside className="sidebar layers" aria-label="レイヤー">
      {nodes.length === 0
        ? <p className="panel-empty">まだ要素がありません。<br />下の作成ツールで描いて始めましょう。</p>
        : <div className="layer-list">{[...nodes].reverse().map((node) => renderLayer(node, nodes))}</div>}
    </aside>
  );
}
