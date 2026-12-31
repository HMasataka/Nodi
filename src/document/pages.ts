import { childNodes } from "@/document/childGroups.ts";
import type { Document, DocumentNode, Page } from "@/document/types.ts";

/** ページを分けていない文書の、ただ1つのページ。ページを足すと、今ある要素はこのページに入る。 */
export const FIRST_PAGE: Page = { id: "pg_first", name: "ページ 1" };

/** 文書のページ。分けていない文書も1ページの文書として扱う。 */
export function documentPages(document: Pick<Document, "pages">): readonly Page[] {
  return document.pages ?? [FIRST_PAGE];
}

/** 最上位の要素を置いているページの ID。 */
export function topLevelPage(node: DocumentNode): string {
  return node.page ?? FIRST_PAGE.id;
}

/** 要素のあるページの ID。フレームや slot の中の要素は、最上位の祖先のページになる。見つからなければ undefined。 */
export function pageOf(document: Document, id: string): string | undefined {
  const contains = (node: DocumentNode): boolean => node.id === id || childNodes(node).some(contains);
  const root = document.children.find(contains);
  return root && topLevelPage(root);
}

/** 1ページの要素だけにした文書。描画や範囲の計算に使い、編集には使わない。 */
export function onPage(document: Document, page: string): Document {
  return document.pages ? { ...document, children: document.children.filter((node) => topLevelPage(node) === page) } : document;
}

/** 最上位に置く要素に、ページの印を付ける。ページを分けていない文書では付けない。 */
export function placedOnPage<T extends DocumentNode>(document: Document, node: T, page = documentPages(document)[0].id): T {
  const plain = withoutPage(node);
  return document.pages ? { ...plain, page } : plain;
}

/** 最上位でなくなる要素から、ページの印を外す。 */
export function withoutPage<T extends DocumentNode>(node: T): T {
  if (node.page === undefined) return node;
  const { page: _removed, ...rest } = node;
  return rest as T;
}

export function pageIssue(document: Document, page: string | undefined): string | null {
  return page === undefined || documentPages(document).some((item) => item.id === page) ? null : `ページが見つかりません: ${page}`;
}
