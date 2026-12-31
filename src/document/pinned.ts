import type { FrameNode } from "@/document/types.ts";
import { maskGroups } from "@/document/masks.ts";

/**
 * 画面 `frame` を、高さ `height` の枠の中で流れるものと、枠に固定するものに分ける。固定するものがなければ `pinned` は null。
 * 固定するものは同じフレームに入れ、枠の中の位置に置く。マスクと、マスクで切り抜かれる要素は、分けると切り抜けないので固定しない。
 */
export function splitPinned(frame: FrameNode, height: number): { scrolled: FrameNode; pinned: FrameNode | null } {
  const children = maskGroups(frame.children).flatMap((group) => group.mask ? [] : group.children.filter((child) => child.pinnedEdge));
  if (children.length === 0) return { scrolled: frame, pinned: null };
  const separated = new Set(children);
  return {
    scrolled: { ...frame, children: frame.children.filter((child) => !separated.has(child)) },
    pinned: { ...frame, height, shadows: [], style: { cornerRadii: frame.style.cornerRadii, fill: null, stroke: null, border: {} },
      children: children.map((child) => child.pinnedEdge === "bottom" ? { ...child, y: child.y + height - frame.height } : child) },
  };
}
