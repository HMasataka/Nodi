import { childNodes } from "@/document/childGroups.ts";
import { collectNodes } from "@/document/commands/tree.ts";
import { definitionSlots } from "@/document/instances.ts";
import { instanceChildGeometry } from "@/document/geometry.ts";
import type { Document, DocumentNode, Geometry } from "@/document/types";

/** インスタンスの slot の、文書基準の範囲。 */
export interface SlotArea { instanceId: string; key: string; name: string; bounds: Geometry }

/** 文書の中のインスタンスの slot の範囲。`resolved` はインスタンスと自動レイアウトを解決した文書。`instanceIds` を渡すとそのインスタンスだけ。 */
export function slotAreas(document: Document, resolved: Document, instanceIds?: ReadonlySet<string>): SlotArea[] {
  const areas: SlotArea[] = [];
  const visit = (node: DocumentNode) => {
    if (node.type === "instance" && (!instanceIds || instanceIds.has(node.id))) {
      const definition = document.components.find((component) => component.id === node.componentRef);
      for (const { key, name } of definition ? definitionSlots(definition.node) : []) {
        const bounds = instanceChildGeometry(resolved, node.id, key);
        if (bounds) areas.push({ instanceId: node.id, key, name, bounds });
      }
    }
    childNodes(node).forEach(visit);
  };
  document.children.forEach(visit);
  return areas;
}

/**
 * ドラッグしている要素を入れる slot。点を含む slot のうち最前面（あとに並ぶもの）を選ぶ。
 * ドラッグしている要素自身や、その中のインスタンスの slot、すでにその要素が入っている slot は選ばない。
 */
export function slotDropTarget(document: Document, areas: readonly SlotArea[], point: { x: number; y: number }, draggedId: string): SlotArea | undefined {
  const dragged = collectNodes(document.children).find((node) => node.id === draggedId);
  if (!dragged) return undefined;
  const inside = new Set(collectNodes([dragged]).map((node) => node.id));
  const contains = ({ bounds }: SlotArea) => point.x >= bounds.x && point.x <= bounds.x + bounds.width && point.y >= bounds.y && point.y <= bounds.y + bounds.height;
  return [...areas].reverse().find((area) => {
    if (inside.has(area.instanceId) || !contains(area)) return false;
    const instance = collectNodes(document.children).find((node) => node.id === area.instanceId);
    return !(instance?.type === "instance" && instance.slots?.[area.key]?.some((node) => node.id === draggedId));
  });
}
