import type { DocumentNode } from "@/document/types.ts";
import { STROKE_MITER_LIMIT } from "@/document/stroke.ts";
import { textOutline } from "@/rendering/textLayout.ts";
import { commandBounds, vectorShape } from "@/document/shapePath.ts";
import { nodeTransform, transformPoint } from "@/document/transform.ts";

export interface Area { left: number; top: number; right: number; bottom: number }
export const expand = ({ left, top, right, bottom }: Area, by: number): Area => ({ left: left - by, top: top - by, right: right + by, bottom: bottom + by });
const union = (first: Area, second: Area): Area => ({ left: Math.min(first.left, second.left), top: Math.min(first.top, second.top), right: Math.max(first.right, second.right), bottom: Math.max(first.bottom, second.bottom) });

/** 影とぼかしが、中身から外へ広がる量。 */
export function effectReach(node: DocumentNode): number {
  return node.blur * 3 + Math.max(0, ...node.shadows.map((shadow) => Math.max(Math.abs(shadow.offsetX), Math.abs(shadow.offsetY)) + shadow.blur * 1.5 + Math.abs(shadow.spread))) + 2;
}

/** 要素の左上から見た、中身を描く範囲。影とぼかしは含まない。フィルターの範囲は、狭すぎると切れ、広すぎると粗くなる。 */
export function contentArea(node: DocumentNode): Area {
  const box = { left: 0, top: 0, right: node.width, bottom: node.height };
  switch (node.type) {
    case "text": return expand(box, textOutline(node)?.width ?? 0);
    case "icon": return expand(box, node.style.strokeWidth);
    case "rectangle":
    case "ellipse": return expand(box, (node.style.stroke?.width ?? 0) * 2);
    case "path": return expand(union(box, commandBounds(vectorShape(node, () => "#000000").fill)), (node.style.stroke?.width ?? 0) * STROKE_MITER_LIMIT);
    case "frame": {
      const own = expand(box, (node.style.stroke?.width ?? 0) * 2);
      return node.clipContent ? own : node.children.filter((child) => child.visible).map(areaInParent).reduce(union, own);
    }
    default: return box;
  }
}

/** 親の座標での、影とぼかしを含む描く範囲。 */
export function areaInParent(node: DocumentNode): Area {
  const { left, top, right, bottom } = expand(contentArea(node), effectReach(node));
  const transform = nodeTransform(node);
  return [{ x: left, y: top }, { x: right, y: top }, { x: left, y: bottom }, { x: right, y: bottom }].map((corner) => transformPoint(transform, corner))
    .map(({ x, y }) => ({ left: x, top: y, right: x, bottom: y })).reduce(union);
}
