import type { DocumentNode, Repeat } from "@/document/types.ts";

/** 木をたどるのに要る項目だけを持つ要素。保存形式（省略あり）と内部モデルのどちらの要素も当てはまる。 */
export type TreeNode<N> =
  | { id: string; type: "frame"; children: N[]; repeat?: Repeat }
  | { id: string; type: "instance"; componentRef: string; slots?: Record<string, N[]> }
  | { id: string; type: Exclude<DocumentNode["type"], "frame" | "instance"> };

/** 子の並びの1つ。フレームの `children`、またはインスタンスの slot に差し替えた中身。`path` は要素から見た場所。 */
export interface ChildGroup<N> { path: (string | number)[]; nodes: N[] }

/**
 * 要素の直下にある子の並び。フレームは `children`、インスタンスは slot ごとの差し替えた中身を返す。
 * 文書の木をたどる処理（検索・更新・検証）はこれを使い、slot の中身も文書の一部として扱う。
 */
export function childGroups<N extends TreeNode<N>>(node: N): ChildGroup<N>[] {
  if (node.type === "frame") return [{ path: ["children"], nodes: node.children }];
  if (node.type === "instance") {
    return Object.entries(node.slots ?? {}).map(([key, nodes]) => ({ path: ["slots", key], nodes }));
  }
  return [];
}

/** 要素の直下の子をすべて並べる（フレームの子と slot の中身）。 */
export function childNodes<N extends TreeNode<N>>(node: N): N[] {
  return childGroups(node).flatMap((group) => group.nodes);
}

/** 子の並びごとに `map` を適用した要素を返す。変更がなければ入力と同じ参照を返す。 */
export function mapChildGroups(node: DocumentNode, map: (nodes: DocumentNode[]) => DocumentNode[]): DocumentNode {
  if (node.type === "frame") {
    const children = map(node.children);
    return children === node.children ? node : { ...node, children };
  }
  if (node.type === "instance" && node.slots && Object.keys(node.slots).length > 0) {
    let changed = false;
    const slots = Object.fromEntries(Object.entries(node.slots).map(([key, nodes]) => {
      const next = map(nodes);
      if (next !== nodes) changed = true;
      return [key, next];
    }));
    return changed ? { ...node, slots } : node;
  }
  return node;
}
