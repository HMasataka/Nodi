import { Result } from "@praha/byethrow";

import { mapTree } from "@/document/documentNodes.ts";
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

/** `used` にない新しい ID を作り、`used` に足す。 */
export function uniqueId(prefix: string, used: Set<string>): string {
  let id: string;
  do {
    id = `${prefix}${crypto.randomUUID()}`;
  } while (used.has(id));
  used.add(id);
  return id;
}

/** 要素とその子孫（slot の中身を含む）を、新しい ID で写す。`copied` には、元の ID から新しい ID への対応を足す。 */
export function copyTree(node: DocumentNode, used: Set<string>, copied = new Map<string, string>()): DocumentNode {
  return mapTree(node, (source) => {
    const id = uniqueId("nd_", used);
    copied.set(source.id, id);
    return { ...source, id };
  });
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
