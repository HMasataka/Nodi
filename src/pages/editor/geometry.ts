import { findNode } from "@/document/commands/tree.ts";
import { composeTransform, IDENTITY_TRANSFORM, invertTransform, nodeTransform, orientPoint, type Transform, transformPoint, transformVector } from "@/document/transform.ts";
import type { Document, Geometry, RotatedGeometry } from "@/document/types.ts";
import { listLocatedNodes, walkVisibleNodes } from "@/document/geometry.ts";

export { absoluteGeometry } from "@/document/geometry.ts";

export interface Point { x: number; y: number }

export function pointOnCanvas(clientX: number, clientY: number, bounds: { left: number; top: number }, zoom: number): Point {
  return { x: (clientX - bounds.left) / zoom, y: (clientY - bounds.top) / zoom };
}

export function frameOrigin(document: Document, id: string): Point | null {
  const transform = frameTransform(document, id);
  return transform ? transformPoint(transform, { x: 0, y: 0 }) : null;
}

export function frameTransform(document: Document, id: string): Transform | null {
  return listLocatedNodes(document).find(({ node }) => node.id === id && node.type === "frame")?.world ?? null;
}

/**
 * 描いた要素を入れるフレームの座標から、文書の座標への変換。フレームの上でなければ文書の座標のまま。
 * 位置は画面に出している文書 `shown` から求める。文書のフレームでないもの（インスタンスの中）には描けないので null。
 */
export function drawingParentTransform(document: Document, shown: Document, frameId: string | null): Transform | null {
  if (frameId === null) return IDENTITY_TRANSFORM;
  return findNode(document, frameId)?.type === "frame" ? frameTransform(shown, frameId) : null;
}

function overlaps(first: Geometry, second: Geometry): boolean {
  const horizontal = first.x < second.x + second.width && second.x < first.x + first.width;
  const vertical = first.y < second.y + second.height && second.y < first.y + first.height;
  return horizontal && vertical;
}

// 範囲選択で選ばれる最小の大きさ。これより小さいドラッグはクリックとみなす。
const MIN_MARQUEE_SIZE = 3;

/**
 * 範囲選択で選ぶ要素と、その表示上の外接枠。`shown` は画面に出している文書。
 * インスタンスの中の定義の要素は直接選べないので、`selectable` に文書の要素の ID を渡して除く。
 */
export function marqueeTargets(shown: Document, selection: { start: Point; end: Point }, selectable?: ReadonlySet<string>): { id: string; bounds: Geometry }[] {
  const bounds = drawingGeometry(selection.start, selection.end);
  if (bounds.width < MIN_MARQUEE_SIZE || bounds.height < MIN_MARQUEE_SIZE) return [];
  const hits: { id: string; bounds: Geometry }[] = [];
  walkVisibleNodes(shown, ({ node, visible }) => {
    if (overlaps(visible, bounds) && (!selectable || selectable.has(node.id))) hits.push({ id: node.id, bounds: visible });
  });
  return hits;
}

export function drawingGeometry(start: Point, end: Point, parent: Point | Transform = IDENTITY_TRANSFORM): Geometry {
  const localStart = "a" in parent ? transformPoint(invertTransform(parent), start) : { x: start.x - parent.x, y: start.y - parent.y };
  const localEnd = "a" in parent ? transformPoint(invertTransform(parent), end) : { x: end.x - parent.x, y: end.y - parent.y };
  return {
    x: Math.min(localStart.x, localEnd.x),
    y: Math.min(localStart.y, localEnd.y),
    width: Math.abs(localEnd.x - localStart.x),
    height: Math.abs(localEnd.y - localStart.y),
  };
}

export function geometryWithFixedCorner(node: RotatedGeometry, width: number, height: number): Geometry {
  const centerChange = { x: (width - node.width) / 2, y: (height - node.height) / 2 };
  const rotated = orientPoint(centerChange, node);
  return { x: node.x + rotated.x - centerChange.x, y: node.y + rotated.y - centerChange.y, width, height };
}

// つまみの位置。1 は右端・下端、0 は左端・上端。
export type ResizeCorner = { x: 0 | 1; y: 0 | 1 };
export const RESIZE_CORNERS: readonly ResizeCorner[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }];

// つまみと反対の角を動かさずに大きさを変える。回転・反転していても、反対の角の画面上の位置を保つ。
export function geometryWithAnchor(node: RotatedGeometry, width: number, height: number, corner: ResizeCorner): Geometry {
  const anchorBefore = { x: (corner.x ? 0 : node.width) - node.width / 2, y: (corner.y ? 0 : node.height) - node.height / 2 };
  const anchorAfter = { x: (corner.x ? 0 : width) - width / 2, y: (corner.y ? 0 : height) - height / 2 };
  const before = orientPoint(anchorBefore, node);
  const after = orientPoint(anchorAfter, node);
  const center = { x: node.x + node.width / 2 + before.x - after.x, y: node.y + node.height / 2 + before.y - after.y };
  return { x: center.x - width / 2, y: center.y - height / 2, width, height };
}

export function resizeFromWorldDelta(node: RotatedGeometry, parent: Transform, delta: Point, corner: ResizeCorner = { x: 1, y: 1 }): Geometry {
  const orientation = composeTransform(parent, nodeTransform(node));
  const local = transformVector(invertTransform(orientation), delta);
  const width = Math.max(1, node.width + (corner.x ? local.x : -local.x));
  const height = Math.max(1, node.height + (corner.y ? local.y : -local.y));
  return geometryWithAnchor(node, width, height, corner);
}
