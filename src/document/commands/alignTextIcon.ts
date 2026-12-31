import { Result } from "@praha/byethrow";

import { iconBounds } from "@/document/iconBounds.ts";
import { largestFontSize } from "@/document/textMarks.ts";
import type { Document, TextNode } from "@/document/types.ts";
import { findNode, placeNodes, selectionParents } from "@/document/commands/tree.ts";
import { invertTransform, transformPoint, transformVector } from "@/document/transform.ts";
import { type LocatedNode, locateSelection } from "@/document/geometry.ts";
import { TEXT_PADDING, verticalAlignOffset } from "@/document/textLayout.ts";

export interface TextIconAlignment { textY: number; iconY: number; offset: number; fromX: number; toX: number }
export type TextLineCounter = (node: TextNode) => number;

function singleLine(node: TextNode, countLines?: TextLineCounter): boolean {
  if (node.style.writingMode === "vertical" || !node.content.trim() || /[\r\n]/.test(node.content)) return false;
  if (node.height < largestFontSize(node) * node.style.lineHeight + TEXT_PADDING * 2) return false;
  if (countLines) return countLines(node) === 1;
  // Conservative fallback for non-DOM clients; the editor supplies its renderer's Canvas measurement.
  return Array.from(node.content).length * largestFontSize(node) * 0.6 <= node.width - TEXT_PADDING * 2;
}

function selection(document: Document, ids: string[], countLines?: TextLineCounter) {
  if (new Set(ids).size !== 2) return Result.fail(new Error("1行のテキストとアイコンを1つずつ選択してください"));
  for (const id of ids) if (!findNode(document, id)) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  const selected = new Set(ids);
  const { parentIds, inAutoLayout } = selectionParents(document, selected);
  if (parentIds.size > 1 || inAutoLayout) return Result.fail(new Error("同じ親の自由配置要素だけを選択してください"));
  const entries = locateSelection(document, selected);
  if (entries.length !== 2) return Result.fail(new Error("親子の要素を同時に選択できません"));
  const text = entries.find((entry): entry is LocatedNode & { node: TextNode } => entry.node.type === "text");
  const icon = entries.find(({ node }) => ["rectangle", "ellipse", "path", "image", "icon"].includes(node.type));
  if (!text || !icon || text.node.isMask || ("isMask" in icon.node && icon.node.isMask)) {
    return Result.fail(new Error("テキストと図形・パス・画像・アイコンを1つずつ選択してください"));
  }
  if (!singleLine(text.node, countLines)) return Result.fail(new Error("折り返しのない、横書きの1行のテキストを選択してください"));
  return Result.succeed({ text, icon });
}

export function measureTextIconAlignment(document: Document, ids: string[], countLines?: TextLineCounter): Result.Result<TextIconAlignment, Error> {
  const result = selection(document, ids, countLines);
  if (Result.isFailure(result)) return result;
  const { text, icon } = result.value;
  const lineHeight = largestFontSize(text.node) * text.node.style.lineHeight;
  const textY = transformPoint(text.world, { x: text.node.width / 2, y: verticalAlignOffset(text.node.style.verticalAlign, text.node.height - lineHeight - TEXT_PADDING * 2) + TEXT_PADDING + lineHeight / 2 }).y;
  const bounds = iconBounds(icon.node, icon.world, icon.absolute);
  const iconY = bounds.y + bounds.height / 2;
  return Result.succeed({ textY, iconY, offset: textY - iconY,
    fromX: Math.min(text.absolute.x, bounds.x), toX: Math.max(text.absolute.x + text.absolute.width, bounds.x + bounds.width) });
}

export function alignTextIcon(document: Document, ids: string[], countLines?: TextLineCounter): Result.Result<Document, Error> {
  const result = selection(document, ids, countLines);
  if (Result.isFailure(result)) return result;
  const measurement = measureTextIconAlignment(document, ids, countLines);
  if (Result.isFailure(measurement)) return measurement;
  const { icon } = result.value;
  const delta = transformVector(invertTransform(icon.parent), { x: 0, y: measurement.value.offset });
  const x = icon.node.x + delta.x;
  const y = icon.node.y + delta.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Result.fail(new Error("整列後の座標が不正です"));
  return Result.succeed(placeNodes(document, new Map([[icon.node.id, { x, y }]])));
}
