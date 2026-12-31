import { createContext } from "react";

import type { DocumentNode } from "@/document/types";

// 外側のフレームの反転を重ねた向き。中に出す札の文字を読める向きに戻すのに使う。
export const MirrorContext = createContext({ x: false, y: false });

export function mirroredBy(outer: { x: boolean; y: boolean }, node: DocumentNode) {
  return { x: outer.x !== Boolean(node.flipX), y: outer.y !== Boolean(node.flipY) };
}

/** ノイズを重ねるために写した要素の中か。 */
export const CopyContext = createContext(false);
