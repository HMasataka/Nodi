import { listLocatedNodes } from "@/document/geometry.ts";
import { mapChildGroups } from "@/document/childGroups.ts";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { Result } from "@praha/byethrow";
import { collectNodes, findNode, findParent } from "@/document/commands/tree.ts";
import { composeTransform, IDENTITY_TRANSFORM, invertTransform, normalizeRotation, transformPoint } from "@/document/transform.ts";
import type { Document, DocumentNode } from "@/document/types.ts";
import { type LayoutMeasure, resolveDocumentLayout } from "@/document/layout.ts";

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
      const nextIndex = direction === "front" ? nodes.length - 1 : direction === "back" ? 0
        : direction === "forward" ? Math.min(nodes.length - 1, index + 1) : Math.max(0, index - 1);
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
  /** 移した先の兄弟の中の位置（0 が最背面）。省略時は最前面。 */
  index?: number;
  /** "visual" は見た目の位置と回転を保ち、"local" は親基準の x・y・回転をそのまま使う。既定は "visual"。 */
  keep?: "visual" | "local";
  /** 見た目の位置を求めるときにテキストを測る関数。 */
  measure?: LayoutMeasure;
}

/**
 * 要素を別の親（フレームか最上位）へ移し、兄弟の中の位置を決める。同じ親なら重なり順だけを変える。
 * 自分自身や子孫の中、フレームでない要素（インスタンスを含む）の中へは移せない。slot の中身へは fill_slot で入れる。
 * 見た目を保つときは、自動レイアウトや内容に合わせたあとの位置・大きさ・回転を、新しい親の座標に直して格納する。
 */
export function reparentNode(document: Document, id: string, options: ReparentOptions): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  const { parentId, index, keep = "visual" } = options;
  if (keep !== "visual" && keep !== "local") return Result.fail(new Error("keep は visual か local で指定してください"));
  if (index !== undefined && (!Number.isInteger(index) || index < 0)) return Result.fail(new Error("位置は 0 以上の整数で指定してください"));
  if (parentId !== null) {
    const parent = findNode(document, parentId);
    if (!parent) return Result.fail(new Error(`移す先が見つかりません: ${parentId}`));
    if (collectNodes([node]).some((item) => item.id === parentId)) return Result.fail(new Error("自分自身や子孫の中には移せません"));
    if (parent.type === "instance") return Result.fail(new Error("インスタンスの中には移せません（slot の中身は fill_slot で差し替えます）"));
    if (parent.type !== "frame") return Result.fail(new Error(`フレームの中にだけ移せます: ${parent.name}`));
    if (node.type === "note") return Result.fail(new Error("メモは文書の最上位にだけ置けます"));
  }

  let moved: DocumentNode = node;
  if (keep === "visual") {
    const located = listLocatedNodes(resolveDocumentLayout(resolveDocumentInstances(document), { measure: options.measure }));
    const current = located.find((entry) => entry.node.id === id);
    const parentWorld = parentId === null ? IDENTITY_TRANSFORM : located.find((entry) => entry.node.id === parentId)?.world;
    if (current && parentWorld) {
      // 新しい親から見た変換。回転と反転は線形部分、位置は中心が移る先から求める（nodeTransform の逆）。
      const local = composeTransform(invertTransform(parentWorld), current.world);
      const { width, height } = current.node;
      const center = transformPoint(local, { x: width / 2, y: height / 2 });
      // 線形部分は R(rotation)·diag(scaleX, scaleY) で、行列式の符号は scaleX·scaleY。上下の反転は今のまま保ち、
      // 裏返り（行列式が負）になるかどうかから左右の反転を決める。1列目は scaleX·(cos, sin) なので回転はそこから求める。
      const mirrored = local.a * local.d - local.b * local.c < 0;
      const flipY = Boolean(node.flipY);
      const flipX = mirrored !== flipY;
      const scaleX = flipX ? -1 : 1;
      const rotation = normalizeRotation(Math.atan2(local.b * scaleX, local.a * scaleX) * 180 / Math.PI);
      const round = (value: number) => Number(value.toFixed(6));
      moved = { ...node, x: round(center.x - width / 2), y: round(center.y - height / 2), rotation: round(rotation),
        ...(node.widthConstraint.mode === "hug" ? {} : { width }), ...(node.heightConstraint.mode === "hug" ? {} : { height }) };
      delete moved.flipX;
      if (flipX) moved = { ...moved, flipX: true };
    }
  }

  // 親も位置も見た目の値も変わらないなら、文書をそのまま返す（履歴に空の変更を積まない）。
  const currentParent = findParent(document, id);
  if ((currentParent?.id ?? null) === parentId && currentParent?.type !== "instance") {
    const siblings = currentParent?.type === "frame" ? currentParent.children : document.children;
    const currentIndex = siblings.findIndex((item) => item.id === id);
    const targetIndex = index === undefined ? siblings.length - 1 : Math.min(index, siblings.length - 1);
    const same = (["x", "y", "width", "height", "rotation", "flipX", "flipY"] as const).every((key) => moved[key] === node[key]);
    if (currentIndex === targetIndex && same) return Result.succeed(document);
  }

  // 元の場所（フレームの子・slot の中身・最上位）から外し、移す先に入れる。
  function remove(nodes: DocumentNode[]): DocumentNode[] {
    const index = nodes.findIndex((item) => item.id === id);
    if (index >= 0) return [...nodes.slice(0, index), ...nodes.slice(index + 1)];
    const updated = nodes.map((item) => mapChildGroups(item, remove));
    return updated.every((item, position) => item === nodes[position]) ? nodes : updated;
  }
  const insert = (siblings: DocumentNode[]) => {
    const position = index === undefined ? siblings.length : Math.min(index, siblings.length);
    return [...siblings.slice(0, position), moved, ...siblings.slice(position)];
  };
  const removed = remove(document.children);
  if (parentId === null) return Result.succeed({ ...document, children: insert(removed) });
  function place(nodes: DocumentNode[]): DocumentNode[] {
    return nodes.map((item) => item.id === parentId && item.type === "frame" ? { ...item, children: insert(item.children) } : mapChildGroups(item, place));
  }
  return Result.succeed({ ...document, children: place(removed) });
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
  const existing = collectNodes(document.children);
  const ids = new Set(existing.map((node) => node.id));
  const names = new Set(existing.map((node) => node.name));
  let name = `${source.name} のコピー`;
  let number = 2;
  while (names.has(name)) name = `${source.name} のコピー ${number++}`;

  function copy(node: DocumentNode, root = false): DocumentNode {
    let nextId: string;
    do {
      nextId = `nd_${crypto.randomUUID()}`;
    } while (ids.has(nextId));
    ids.add(nextId);
    const geometry = root ? { x: node.x + 24, y: node.y + 24 } : {};
    const copiedName = root ? name : node.name;
    // フレームの子も、インスタンスの slot に差し替えた中身も、新しい ID で写す。
    return mapChildGroups({ ...node, ...geometry, id: nextId, name: copiedName }, (nodes) => nodes.map((child) => copy(child)));
  }

  const duplicated = copy(source, true);
  function insert(nodes: DocumentNode[]): DocumentNode[] {
    return nodes.flatMap((node) => {
      if (node.id === id) return [node, duplicated];
      return [mapChildGroups(node, insert)];
    });
  }
  return Result.succeed({ document: { ...document, children: insert(document.children) }, node: duplicated });
}
