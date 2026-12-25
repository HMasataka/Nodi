import type { Document } from "@/document/types.ts";
import { documentNodes } from "@/document/documentNodes.ts";

/** `used` にない新しい ID を作り、`used` に足す。 */
export function uniqueId(prefix: string, used: Set<string>): string {
  let id: string;
  do {
    id = `${prefix}${crypto.randomUUID()}`;
  } while (used.has(id));
  used.add(id);
  return id;
}

/** `items` の ID と重ならない新しい ID。 */
export function newItemId(prefix: string, items: readonly { id: string }[]): string {
  return uniqueId(prefix, new Set(items.map((item) => item.id)));
}

/** 要素とコンポーネントに使っている ID。slot の中身と、定義の中の要素を含む。 */
export function usedNodeIds(document: Document): Set<string> {
  return new Set([...documentNodes(document), ...document.components].map((item) => item.id));
}

/** 「色 1」のような連番の名前。1 から順に、使われていない番号を選ぶ。 */
export function numberedName(base: string, used: Iterable<string>): string {
  const names = new Set(used);
  let number = 1;
  while (names.has(`${base} ${number}`)) number++;
  return `${base} ${number}`;
}

/** 複製したものの名前。「（元の名前） のコピー」が使われていれば、2 からの番号を付ける。 */
export function copyName(name: string, items: readonly { name: string }[]): string {
  const base = `${name} のコピー`;
  const names = new Set(items.map((item) => item.name));
  if (!names.has(base)) return base;
  let number = 2;
  while (names.has(`${base} ${number}`)) number++;
  return `${base} ${number}`;
}
