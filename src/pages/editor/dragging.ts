import { Result } from "@praha/byethrow";

import type { SingleDragState } from "@/pages/editor/types.ts";
import type { SlotArea } from "@/pages/editor/slots.ts";
import type { Document, Geometry } from "@/document/types.ts";
import { fillSlot, moveNode } from "@/document/commands/index.ts";
import { IDENTITY_TRANSFORM, invertTransform, type Transform, transformVector } from "@/document/transform.ts";
import { listLocatedNodes, locateSelection } from "@/document/geometry.ts";
import { type Point, resizeFromWorldDelta } from "@/pages/editor/geometry.ts";
import { type SnapGuide, snapMove, snapResize } from "@/pages/editor/snapping.ts";

/** 解決済みの文書での、要素の親の座標から文書の座標への変換。 */
export function parentTransformOf(resolved: Document, id: string): Transform {
  return listLocatedNodes(resolved).find(({ node }) => node.id === id)?.parent ?? IDENTITY_TRANSFORM;
}

/** 文書の座標で `delta` だけ動かしたときの、要素の形（親の座標）とガイド。 */
export function dragGeometry(active: SingleDragState, delta: Point): { geometry: Geometry; guides: SnapGuide[] } {
  if (active.mode === "resize") {
    const proposed = resizeFromWorldDelta(active, active.parentTransform, delta, active.corner);
    // スナップは右下のつまみの位置で合わせるため、ほかのつまみではスナップしない。
    if (active.corner && (!active.corner.x || !active.corner.y)) return { geometry: proposed, guides: [] };
    return snapResize(active.resolved, active.id, proposed, active.zoom);
  }
  const snapped = snapMove(active.resolved, [active.id], delta.x, delta.y, active.zoom);
  const local = transformVector(invertTransform(active.parentTransform), { x: snapped.dx, y: snapped.dy });
  return { geometry: { x: active.x + local.x, y: active.y + local.y, width: active.width, height: active.height }, guides: snapped.guides };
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
