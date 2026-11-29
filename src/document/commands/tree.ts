import { Result } from "@praha/byethrow";

import { childNodes, mapChildGroups } from "@/document/childGroups.ts";
import type { Document, DocumentNode } from "@/document/types.ts";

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

export function collectNodes(nodes: DocumentNode[]): DocumentNode[] {
  return nodes.flatMap((node) => [node, ...collectNodes(childNodes(node))]);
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
