import { childNodes, mapChildGroups } from "@/document/childGroups.ts";
import type { Document, DocumentNode } from "@/document/types.ts";

/** 要素とその子孫（slot の中身を含む）を、親を先にして並べる。 */
export function collectNodes(nodes: readonly DocumentNode[]): DocumentNode[] {
  return nodes.flatMap((node) => [node, ...collectNodes(childNodes(node))]);
}

/** 文書のすべての要素。slot の中身と、コンポーネントの定義の中を含む。上書きの差分は `documentOverrides` でたどる。 */
export function documentNodes(document: Document): DocumentNode[] {
  return collectNodes([...document.children, ...document.components.map((component) => component.node)]);
}

/** 配列の要素に `map` を適用する。変更がなければ入力と同じ参照を返す。 */
export function mapPreserving<T>(items: T[], map: (item: T) => T): T[] {
  const mapped = items.map(map);
  return mapped.every((item, index) => item === items[index]) ? items : mapped;
}

/** 要素とその子孫（slot の中身を含む）に `map` を適用する。`map` は渡された要素だけを変え、子は変えた後の要素からたどる。変更がなければ入力と同じ参照を返す。 */
export function mapTree(node: DocumentNode, map: (node: DocumentNode) => DocumentNode): DocumentNode {
  return mapChildGroups(map(node), (nodes) => mapPreserving(nodes, (child) => mapTree(child, map)));
}

/** 文書のすべての要素（slot の中身と、コンポーネントの定義の中を含む）に `map` を適用する。上書きの差分は `mapDocumentOverrides` で変える。変更がなければ入力と同じ参照を返す。 */
export function mapDocumentNodes(document: Document, map: (node: DocumentNode) => DocumentNode): Document {
  const children = mapPreserving(document.children, (node) => mapTree(node, map));
  const components = mapPreserving(document.components, (component) => {
    const node = mapTree(component.node, map);
    return node === component.node ? component : { ...component, node };
  });
  return children === document.children && components === document.components ? document : { ...document, children, components };
}
