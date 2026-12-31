import { listLocatedNodes } from "@/document/geometry.ts";
import { mapChildGroups } from "@/document/childGroups.ts";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { Result } from "@praha/byethrow";
import { collectNodes, mapPreserving } from "@/document/documentNodes.ts";
import { composeTransform, IDENTITY_TRANSFORM, invertTransform, normalizeRotation, transformPoint } from "@/document/transform.ts";
import { copyName, usedNodeIds } from "@/document/commands/naming.ts";
import { copyTree, findNode, findParent } from "@/document/commands/tree.ts";
import type { Document, DocumentNode } from "@/document/types.ts";
import { type LayoutMeasure, resolveDocumentLayout } from "@/document/layout.ts";
import { pageIssue, pageOf, placedOnPage, withoutPage } from "@/document/pages.ts";

export type LayerDirection = "front" | "back" | "forward" | "backward";

export function deleteNodes(document: Document, ids: string[]): Result.Result<Document, Error> {
  const selected = new Set(ids);
  if (selected.size === 0) return Result.fail(new Error("削除する要素を指定してください"));
  for (const id of selected) if (!findNode(document, id)) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  function remove(nodes: DocumentNode[]): DocumentNode[] {
    return nodes.flatMap((node) => {
      if (selected.has(node.id)) return [];
      return [mapChildGroups(node, remove)];
    });
  }
  return Result.succeed({ ...document, children: remove(document.children) });
}

export function reorderNode(document: Document, id: string, direction: LayerDirection): Result.Result<Document, Error> {
  if (!["front", "back", "forward", "backward"].includes(direction)) return Result.fail(new Error("重なり順の指定が不正です"));
  let found = false;
  function reorder(nodes: DocumentNode[]): DocumentNode[] {
    const index = nodes.findIndex((node) => node.id === id);
    if (index >= 0) {
      found = true;
      // 最上位では、ほかのページの要素を飛ばして、同じページの中の順を変える。
      const siblings = nodes.flatMap((node, position) => node.page === nodes[index].page ? [position] : []);
      const front = siblings.length - 1;
      const current = siblings.indexOf(index);
      const nextIndex = siblings[{ front, back: 0, forward: Math.min(front, current + 1), backward: Math.max(0, current - 1) }[direction]];
      if (index === nextIndex) return nodes;
      const result = [...nodes];
      result.splice(nextIndex, 0, result.splice(index, 1)[0]);
      return result;
    }
    const updated = nodes.map((node) => mapChildGroups(node, reorder));
    return updated.every((node, position) => node === nodes[position]) ? nodes : updated;
  }
  const children = reorder(document.children);
  if (!found) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  return Result.succeed(children === document.children ? document : { ...document, children });
}

export interface ReparentOptions {
  /** 移す先のフレームの ID。null なら最上位。 */
  parentId: string | null;
  /** 最上位に移すときのページ。省略時は今のページ。 */
  page?: string;
  /** 移した先の兄弟の中の位置（0 が最背面）。省略時は最前面。 */
  index?: number;
  /** "visual" は見た目の位置と回転を保ち、"local" は親基準の x・y・回転をそのまま使う。既定は "visual"。 */
  keep?: "visual" | "local";
  /** 見た目の位置を求めるときにテキストを測る関数。 */
  measure?: LayoutMeasure;
}

/** 要素を指定した先へ移せなければ、その理由を返す。 */
function reparentIssue(document: Document, node: DocumentNode, { parentId, page, index, keep = "visual" }: ReparentOptions): string | null {
  if (keep !== "visual" && keep !== "local") return "keep は visual か local で指定してください";
  if (index !== undefined && (!Number.isInteger(index) || index < 0)) return "位置は 0 以上の整数で指定してください";
  if (page !== undefined && parentId !== null) return "ページは最上位へ移すときだけ指定できます";
  if (parentId === null) return pageIssue(document, page);
  const parent = findNode(document, parentId);
  if (!parent) return `移す先が見つかりません: ${parentId}`;
  if (collectNodes([node]).some((item) => item.id === parentId)) return "自分自身や子孫の中には移せません";
  if (parent.type === "instance") return "インスタンスの中には移せません（slot の中身は fill_slot で差し替えます）";
  if (parent.type !== "frame") return `フレームの中にだけ移せます: ${parent.name}`;
  return node.type === "note" ? "メモは文書の最上位にだけ置けます" : null;
}

/** 新しい親の中でも同じ見た目の位置・大きさ・回転になるよう、格納する値を直した要素。位置を求められなければ、そのまま返す。 */
function keepingAppearance(document: Document, node: DocumentNode, parentId: string | null, measure: LayoutMeasure | undefined): DocumentNode {
  const located = listLocatedNodes(resolveDocumentLayout(resolveDocumentInstances(document), { measure }));
  const current = located.find((entry) => entry.node.id === node.id);
  const parentWorld = parentId === null ? IDENTITY_TRANSFORM : located.find((entry) => entry.node.id === parentId)?.world;
  if (!current || !parentWorld) return node;
  // 新しい親から見た変換。回転と反転は線形部分、位置は中心が移る先から求める（nodeTransform の逆）。
  const local = composeTransform(invertTransform(parentWorld), current.world);
  const { width, height } = current.node;
  const center = transformPoint(local, { x: width / 2, y: height / 2 });
  // 線形部分は R(rotation)·diag(scaleX, scaleY) で、行列式の符号は scaleX·scaleY。上下の反転は今のまま保ち、
  // 裏返り（行列式が負）になるかどうかから左右の反転を決める。1列目は scaleX·(cos, sin) なので回転はそこから求める。
  const mirrored = local.a * local.d - local.b * local.c < 0;
  const flipX = mirrored !== Boolean(node.flipY);
  const scaleX = flipX ? -1 : 1;
  const rotation = normalizeRotation(Math.atan2(local.b * scaleX, local.a * scaleX) * 180 / Math.PI);
  const round = (value: number) => Number(value.toFixed(6));
  const moved: DocumentNode = { ...node, x: round(center.x - width / 2), y: round(center.y - height / 2), rotation: round(rotation),
    ...(node.widthConstraint.mode === "hug" ? {} : { width }), ...(node.heightConstraint.mode === "hug" ? {} : { height }) };
  delete moved.flipX;
  return flipX ? { ...moved, flipX: true } : moved;
}

/** 移した結果が、親も兄弟の中の位置も見た目の値も今と同じか。 */
function staysInPlace(document: Document, node: DocumentNode, moved: DocumentNode, parentId: string | null, index: number | undefined): boolean {
  const parent = findParent(document, node.id);
  if ((parent?.id ?? null) !== parentId || parent?.type === "instance" || moved.page !== node.page) return false;
  const siblings = parent?.type === "frame" ? parent.children : document.children.filter((item) => item.page === node.page);
  const currentIndex = siblings.findIndex((item) => item.id === node.id);
  const targetIndex = index === undefined ? siblings.length - 1 : Math.min(index, siblings.length - 1);
  return currentIndex === targetIndex && (["x", "y", "width", "height", "rotation", "flipX", "flipY"] as const).every((key) => moved[key] === node[key]);
}

/** 要素を元の場所（フレームの子・slot の中身・最上位）から外し、移す先に入れる。 */
function relocate(document: Document, moved: DocumentNode, parentId: string | null, index: number | undefined): Document {
  function remove(nodes: DocumentNode[]): DocumentNode[] {
    const position = nodes.findIndex((item) => item.id === moved.id);
    if (position >= 0) return [...nodes.slice(0, position), ...nodes.slice(position + 1)];
    return mapPreserving(nodes, (item) => mapChildGroups(item, remove));
  }
  const insert = (siblings: DocumentNode[]) => {
    // 最上位では、同じページの中で数えた位置に入れる。
    const next = index === undefined ? undefined : siblings.filter((item) => item.page === moved.page)[index];
    const position = next ? siblings.indexOf(next) : siblings.length;
    return [...siblings.slice(0, position), moved, ...siblings.slice(position)];
  };
  function place(nodes: DocumentNode[]): DocumentNode[] {
    return nodes.map((item) => item.id === parentId && item.type === "frame" ? { ...item, children: insert(item.children) } : mapChildGroups(item, place));
  }
  const removed = remove(document.children);
  return { ...document, children: parentId === null ? insert(removed) : place(removed) };
}

/**
 * 要素を別の親（フレームか最上位）へ移し、兄弟の中の位置を決める。同じ親なら重なり順だけを変える。
 * 自分自身や子孫の中、フレームでない要素（インスタンスを含む）の中へは移せない。slot の中身へは fill_slot で入れる。
 * 見た目を保つときは、自動レイアウトや内容に合わせたあとの位置・大きさ・回転を、新しい親の座標に直して格納する。
 */
export function reparentNode(document: Document, id: string, options: ReparentOptions): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  const issue = reparentIssue(document, node, options);
  if (issue) return Result.fail(new Error(issue));
  const { parentId, index, keep = "visual", measure } = options;
  const placed = keep === "visual" ? keepingAppearance(document, node, parentId, measure) : node;
  const moved = parentId === null ? placedOnPage(document, placed, options.page ?? pageOf(document, id)) : withoutPage(placed);
  // 何も変わらないなら、文書をそのまま返す（履歴に空の変更を積まない）。
  return Result.succeed(staysInPlace(document, node, moved, parentId, index) ? document : relocate(document, moved, parentId, index));
}

export function deleteNode(document: Document, id: string): Result.Result<Document, Error> {
  return deleteNodes(document, [id]);
}

export function duplicateNode(
  document: Document,
  id: string,
): Result.Result<{ document: Document; node: DocumentNode }, Error> {
  const source = findNode(document, id);
  if (!source) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  const name = copyName(source.name, collectNodes(document.children));
  const duplicated: DocumentNode = { ...copyTree(source, usedNodeIds(document)), x: source.x + 24, y: source.y + 24, name };
  function insert(nodes: DocumentNode[]): DocumentNode[] {
    return nodes.flatMap((node) => {
      if (node.id === id) return [node, duplicated];
      return [mapChildGroups(node, insert)];
    });
  }
  return Result.succeed({ document: { ...document, children: insert(document.children) }, node: duplicated });
}
