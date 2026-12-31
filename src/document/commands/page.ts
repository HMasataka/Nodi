import { Result } from "@praha/byethrow";

import { findNode } from "@/document/commands/tree.ts";
import type { LayoutMeasure } from "@/document/layout.ts";
import { mapPreserving } from "@/document/documentNodes.ts";
import { reparentNode } from "@/document/commands/structure.ts";
import { selectionRoots } from "@/document/commands/update.ts";
import { validateName } from "@/document/commands/validation.ts";
import type { Document, Page } from "@/document/types.ts";
import { documentPages, FIRST_PAGE, pageIssue, placedOnPage, topLevelPage, withoutPage } from "@/document/pages.ts";
import { newItemId, numberedName } from "@/document/commands/naming.ts";

/** ページの一覧を替え、最上位の要素の印を付け直す。名前も付けていない1ページに戻ったら、ページを分けていない文書にする。 */
function withPages(document: Document, pages: readonly Page[]): Document {
  const { pages: _removed, ...rest } = document;
  if (pages.length === 1 && pages[0].id === FIRST_PAGE.id && pages[0].name === FIRST_PAGE.name) return { ...rest, children: mapPreserving(document.children, withoutPage) };
  const next = { ...rest, pages: [...pages] };
  return { ...next, children: mapPreserving(document.children, (node) => placedOnPage(next, node, topLevelPage(node))) };
}

export function addPage(document: Document, name?: string): Result.Result<{ document: Document; page: Page }, Error> {
  const pages = documentPages(document);
  const page: Page = { id: newItemId("pg_", pages), name: name ?? numberedName("ページ", pages.map((item) => item.name)) };
  const named = validateName(page.name);
  return Result.isFailure(named) ? named : Result.succeed({ document: withPages(document, [...pages, page]), page });
}

export function renamePage(document: Document, id: string, name: string): Result.Result<Document, Error> {
  const issue = pageIssue(document, id);
  if (issue) return Result.fail(new Error(issue));
  const named = validateName(name);
  if (Result.isFailure(named)) return named;
  const pages = documentPages(document);
  if (pages.some((page) => page.id === id && page.name === name)) return Result.succeed(document);
  return Result.succeed(withPages(document, pages.map((page) => page.id === id ? { ...page, name } : page)));
}

/** ページを `index` 番目（0 が先頭）に並べ替える。 */
export function movePage(document: Document, id: string, index: number): Result.Result<Document, Error> {
  const issue = pageIssue(document, id);
  if (issue) return Result.fail(new Error(issue));
  const pages = documentPages(document);
  if (!Number.isInteger(index) || index < 0 || index >= pages.length) return Result.fail(new Error(`位置は 0〜${pages.length - 1} の整数で指定してください`));
  if (pages[index].id === id) return Result.succeed(document);
  const others = pages.filter((page) => page.id !== id);
  return Result.succeed(withPages(document, [...others.slice(0, index), pages.find((page) => page.id === id)!, ...others.slice(index)]));
}

/** ページを、置いている要素ごと削除する。最後の1ページは消せない。 */
export function removePage(document: Document, id: string): Result.Result<Document, Error> {
  const issue = pageIssue(document, id);
  if (issue) return Result.fail(new Error(issue));
  const pages = documentPages(document);
  if (pages.length === 1) return Result.fail(new Error("最後のページは削除できません"));
  return Result.succeed(withPages({ ...document, children: document.children.filter((node) => topLevelPage(node) !== id) }, pages.filter((page) => page.id !== id)));
}

/** 要素を別のページの最上位へ移す。見た目の位置・大きさ・回転を保ち、重なり順は移す先の最前面にする。 */
export function moveNodesToPage(document: Document, ids: readonly string[], page: string, measure?: LayoutMeasure): Result.Result<Document, Error> {
  const missing = ids.find((id) => !findNode(document, id));
  if (missing !== undefined) return Result.fail(new Error(`要素が見つかりません: ${missing}`));
  const roots = selectionRoots(document.children, new Set(ids));
  if (roots.length === 0) return Result.fail(new Error("移す要素を指定してください"));
  let current = document;
  for (const { id } of roots) {
    const moved = reparentNode(current, id, { parentId: null, page, measure });
    if (Result.isFailure(moved)) return moved;
    current = moved.value;
  }
  return Result.succeed(current);
}
