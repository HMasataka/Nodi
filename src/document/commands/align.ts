import { Result } from "@praha/byethrow";

import type { Document } from "@/document/types.ts";
import { locateSelection } from "@/document/geometry.ts";
import { findNode, placeNodes } from "@/document/commands/tree.ts";
import { invertTransform, transformVector } from "@/document/transform.ts";

export type Alignment = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";

export function alignNodes(document: Document, ids: string[], alignment: Alignment): Result.Result<Document, Error> {
  if (!["left", "centerX", "right", "top", "centerY", "bottom"].includes(alignment)) return Result.fail(new Error("整列方向が不正です"));
  const selected = new Set(ids);
  for (const id of selected) if (!findNode(document, id)) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  const located = locateSelection(document, selected);
  if (located.length < 2) return Result.fail(new Error("異なる2つ以上の要素を選択してください"));
  const left = Math.min(...located.map(({ absolute }) => absolute.x));
  const top = Math.min(...located.map(({ absolute }) => absolute.y));
  const right = Math.max(...located.map(({ absolute }) => absolute.x + absolute.width));
  const bottom = Math.max(...located.map(({ absolute }) => absolute.y + absolute.height));
  const target = alignment === "left" ? left : alignment === "right" ? right : alignment === "centerX" ? (left + right) / 2
    : alignment === "top" ? top : alignment === "bottom" ? bottom : (top + bottom) / 2;
  const positions = new Map(located.map(({ node, absolute, parent }) => {
    const current = alignment === "left" ? absolute.x : alignment === "right" ? absolute.x + absolute.width
      : alignment === "centerX" ? absolute.x + absolute.width / 2 : alignment === "top" ? absolute.y
        : alignment === "bottom" ? absolute.y + absolute.height : absolute.y + absolute.height / 2;
    const delta = alignment === "left" || alignment === "right" || alignment === "centerX"
      ? { x: target - current, y: 0 } : { x: 0, y: target - current };
    const local = transformVector(invertTransform(parent), delta);
    return [node.id, { x: node.x + local.x, y: node.y + local.y }] as const;
  }));
  if ([...positions.values()].some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return Result.fail(new Error("整列後の座標が不正です"));
  return Result.succeed(placeNodes(document, positions));
}
