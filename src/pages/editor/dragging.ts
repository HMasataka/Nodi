import { Result } from "@praha/byethrow";

import { locateSelection } from "@/document/geometry.ts";
import type { SlotArea } from "@/pages/editor/slots.ts";
import type { Document, Geometry, PathNode, VectorPathCommand } from "@/document/types.ts";
import { fillSlot, findNode, moveNode, moveNodes, setNodeGeometry } from "@/document/commands/index.ts";
import type { GroupDragState, ScreenDocuments, SingleDragState } from "@/pages/editor/types.ts";
import { invertTransform, type Transform, transformPoint, transformVector } from "@/document/transform.ts";
import { movePathPoint, type PathPointPart } from "@/document/pathEdit.ts";
import { type Point, resizeFromWorldDelta } from "@/pages/editor/geometry.ts";
import { type SnapGuide, snapMove, snapResize } from "@/pages/editor/snapping.ts";

/**
 * 要素を掴んだときの基準。解決した文書から求める。画面に出している要素は、再生中のアニメーションの途中の値を持つことがあるので使わない。
 * 文書の要素でなければ null。
 */
export function grabNode({ resolved }: Pick<ScreenDocuments, "resolved">, id: string): Pick<SingleDragState, "id" | "resolved" | "base" | "parentTransform"> | null {
  const located = locateSelection(resolved, new Set([id]))[0];
  return located ? { id, resolved, base: located.node, parentTransform: located.parent } : null;
}

// 文書の座標で `delta` だけ動かしたときの、解決後の要素の形（親の座標）とガイド。
function dragGeometry({ mode, base, corner, id, parentTransform, resolved, zoom }: SingleDragState, delta: Point): { geometry: Geometry; guides: SnapGuide[] } {
  if (mode === "resize") {
    const proposed = resizeFromWorldDelta(base, parentTransform, delta, corner);
    // スナップは右下のつまみの位置で合わせるため、ほかのつまみではスナップしない。
    if (corner && (!corner.x || !corner.y)) return { geometry: proposed, guides: [] };
    return snapResize(resolved, id, proposed, zoom);
  }
  const snapped = snapMove(resolved, [id], delta.x, delta.y, zoom);
  const local = transformVector(invertTransform(parentTransform), { x: snapped.dx, y: snapped.dy });
  return { geometry: { x: base.x + local.x, y: base.y + local.y, width: base.width, height: base.height }, guides: snapped.guides };
}

/**
 * 要素を文書の座標で `delta` だけ動かした文書とガイド。
 * 保存する位置は解決後の位置と違うことがある（自動レイアウトの中など）ので、動かした分だけを元の値に足す。
 */
export function dragNode(active: SingleDragState, delta: Point): { document: Result.Result<Document, Error>; guides: SnapGuide[] } {
  const { original, id, base } = active;
  const { geometry, guides } = dragGeometry(active, delta);
  const stored = findNode(original, id);
  if (!stored) return { document: Result.fail(new Error(`要素が見つかりません: ${id}`)), guides };
  const shift = (from: number, before: number, after: number) => from === before ? after : from + after - before;
  const next = { ...geometry, x: shift(stored.x, base.x, geometry.x), y: shift(stored.y, base.y, geometry.y) };
  // つまみを掴んだときの大きさ（内容に合わせた解決後の値）を基準に、変えた向きだけを反映する。
  return { document: setNodeGeometry(original, id, next, base), guides };
}

/** 選んだ複数の要素を文書の座標で `delta` だけ動かした文書とガイド。 */
export function dragGroup({ original, resolved, ids, zoom }: GroupDragState, delta: Point): { document: Result.Result<Document, Error>; guides: SnapGuide[] } {
  const { dx, dy, guides } = snapMove(resolved, ids, delta.x, delta.y, zoom);
  return { document: moveNodes(original, ids, dx, dy), guides };
}

/** パスの点かハンドルを、文書の座標の `pointer` へ動かした命令。`world` は画面に出ているパスの座標から文書の座標への変換。 */
export function dragPathPoint(node: PathNode, world: Transform, index: number, part: PathPointPart, pointer: Point): VectorPathCommand[] | null {
  const local = transformPoint(invertTransform(world), pointer);
  return movePathPoint(node.commands, index, part, { x: local.x / node.width, y: local.y / node.height });
}

/** 要素を元の場所から slot へ移し、落とした位置が slot の中でも同じ見た目の位置になるよう座標を直す。 */
export function dropIntoSlot(active: Pick<SingleDragState, "original" | "resolved" | "id">, target: SlotArea, delta: Point): Result.Result<Document, Error> {
  const filled = fillSlot(active.original, target.instanceId, target.key, [active.id]);
  const located = locateSelection(active.resolved, new Set([active.id]))[0];
  if (Result.isFailure(filled) || !located) return filled;
  // 回転していても中心は外接枠の中心と同じなので、中心を合わせてから左上を求める。
  const { absolute, node } = located;
  const x = absolute.x + absolute.width / 2 + delta.x - target.bounds.x - node.width / 2;
  const y = absolute.y + absolute.height / 2 + delta.y - target.bounds.y - node.height / 2;
  return moveNode(filled.value, active.id, Math.round(x), Math.round(y));
}
