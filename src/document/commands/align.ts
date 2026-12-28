import { Result } from "@praha/byethrow";

import type { Document } from "@/document/types.ts";
import { locateSelection } from "@/document/geometry.ts";
import { findNode, placeNodes } from "@/document/commands/tree.ts";
import { invertTransform, transformVector } from "@/document/transform.ts";

export type Alignment = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";

/** 揃える位置。`target` は選択全体の始点と終点から、`position` は要素の始点と大きさから求める。 */
interface Anchor { target(start: number, end: number): number; position(start: number, size: number): number }
const START: Anchor = { target: (start) => start, position: (start) => start };
const CENTER: Anchor = { target: (start, end) => (start + end) / 2, position: (start, size) => start + size / 2 };
const END: Anchor = { target: (_start, end) => end, position: (start, size) => start + size };

const ALIGNMENTS: Record<Alignment, { axis: "x" | "y"; anchor: Anchor }> = {
  left: { axis: "x", anchor: START }, centerX: { axis: "x", anchor: CENTER }, right: { axis: "x", anchor: END },
  top: { axis: "y", anchor: START }, centerY: { axis: "y", anchor: CENTER }, bottom: { axis: "y", anchor: END },
};

export function alignNodes(document: Document, ids: string[], alignment: Alignment): Result.Result<Document, Error> {
  if (!Object.keys(ALIGNMENTS).includes(alignment)) return Result.fail(new Error("整列方向が不正です"));
  const selected = new Set(ids);
  for (const id of selected) if (!findNode(document, id)) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  const located = locateSelection(document, selected);
  if (located.length < 2) return Result.fail(new Error("異なる2つ以上の要素を選択してください"));
  const { axis, anchor } = ALIGNMENTS[alignment];
  const size = axis === "x" ? "width" : "height";
  const start = Math.min(...located.map(({ absolute }) => absolute[axis]));
  const end = Math.max(...located.map(({ absolute }) => absolute[axis] + absolute[size]));
  const target = anchor.target(start, end);
  const positions = new Map(located.map(({ node, absolute, parent }) => {
    const distance = target - anchor.position(absolute[axis], absolute[size]);
    const local = transformVector(invertTransform(parent), axis === "x" ? { x: distance, y: 0 } : { x: 0, y: distance });
    return [node.id, { x: node.x + local.x, y: node.y + local.y }] as const;
  }));
  if ([...positions.values()].some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return Result.fail(new Error("整列後の座標が不正です"));
  return Result.succeed(placeNodes(document, positions));
}
