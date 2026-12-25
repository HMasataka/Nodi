import { Result } from "@praha/byethrow";

import { uniqueId } from "@/document/commands/naming.ts";
import { childNodes, mapChildGroups } from "@/document/childGroups.ts";
import type { Document, DocumentNode } from "@/document/types.ts";
import { mapPreserving, mapTree } from "@/document/documentNodes.ts";

export function findNode(document: Document, id: string): DocumentNode | undefined {
  function search(nodes: DocumentNode[]): DocumentNode | undefined {
    for (const node of nodes) {
      if (node.id === id) return node;
      const child = search(childNodes(node));
      if (child) return child;
    }
  }
  return search(document.children);
}

/** 要素の親（フレームか、slot の中身ならインスタンス）。最上位の要素や見つからないときは undefined。 */
export function findParent(document: Document, id: string): DocumentNode | undefined {
  function search(nodes: DocumentNode[], parent: DocumentNode | undefined): DocumentNode | undefined | null {
    for (const node of nodes) {
      if (node.id === id) return parent ?? null;
      const found = search(childNodes(node), node);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  return search(document.children, undefined) ?? undefined;
}

/** 要素とその子孫（slot の中身を含む）を、新しい ID で写す。`copied` には、元の ID から新しい ID への対応を足す。 */
export function copyTree(node: DocumentNode, used: Set<string>, copied = new Map<string, string>()): DocumentNode {
  return mapTree(node, (source) => {
    const id = uniqueId("nd_", used);
    copied.set(source.id, id);
    return { ...source, id };
  });
}

/** 要素を、ID ごとに指定した位置（親の座標）へ置く。変更がなければ入力と同じ参照を返す。 */
export function placeNodes(document: Document, positions: ReadonlyMap<string, { x: number; y: number }>): Document {
  function place(nodes: DocumentNode[]): DocumentNode[] {
    return mapPreserving(nodes, (node) => {
      const position = positions.get(node.id);
      if (!position) return mapChildGroups(node, place);
      return node.x === position.x && node.y === position.y ? node : { ...node, ...position };
    });
  }
  const children = place(document.children);
  return children === document.children ? document : { ...document, children };
}

/** 選んだ要素の親（最上位は null）と、自動レイアウトのフレームの子を含むか。slot の中身は調べない。 */
export function selectionParents(document: Document, ids: ReadonlySet<string>): { parentIds: Set<string | null>; inAutoLayout: boolean } {
  const parentIds = new Set<string | null>();
  let inAutoLayout = false;
  function walk(nodes: DocumentNode[], parentId: string | null, managed: boolean): void {
    for (const node of nodes) {
      if (ids.has(node.id)) {
        parentIds.add(parentId);
        inAutoLayout ||= managed;
      }
      if (node.type === "frame") walk(node.children, node.id, node.layoutMode !== "none");
    }
  }
  walk(document.children, null, false);
  return { parentIds, inAutoLayout };
}

export function updateNode(
  document: Document,
  id: string,
  update: (node: DocumentNode) => DocumentNode,
): Result.Result<Document, Error> {
  let found = false;
  function updateChildren(nodes: DocumentNode[]): DocumentNode[] {
    const updated = nodes.map((node) => {
      if (found) return node;
      if (node.id === id) {
        found = true;
        return update(node);
      }
      return mapChildGroups(node, updateChildren);
    });
    return updated.every((node, index) => node === nodes[index]) ? nodes : updated;
  }
  const children = updateChildren(document.children);
  if (!found) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  return Result.succeed(children === document.children ? document : { ...document, children });
}
