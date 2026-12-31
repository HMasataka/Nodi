import { Result } from "@praha/byethrow";

import { sameValue } from "@/document/sameValue.ts";
import { type Color, type Document } from "@/document/types.ts";
import { findNode, updateNode } from "@/document/commands/tree.ts";
import { iconIssue, iconStyleIssue } from "@/document/commands/validation.ts";

export interface IconPatch {
  /** 同じアイコン集の中での名前。 */
  icon?: string;
  color?: Color;
  strokeWidth?: number;
}

/** アイコンの名前・色・線の太さを変える。存在しない名前はエラーにする。 */
export function setIcon(document: Document, id: string, patch: IconPatch): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "icon") return Result.fail(new Error(`アイコンが見つかりません: ${id}`));
  if (patch.icon === undefined && patch.color === undefined && patch.strokeWidth === undefined) return Result.fail(new Error("変更する属性を指定してください"));
  const issue = (patch.icon === undefined ? null : iconIssue(node.library, patch.icon)) ?? iconStyleIssue(document, patch.color, patch.strokeWidth, node);
  if (issue) return Result.fail(new Error(issue));
  const icon = patch.icon ?? node.icon;
  const color = patch.color ?? node.style.color;
  const strokeWidth = patch.strokeWidth ?? node.style.strokeWidth;
  if (icon === node.icon && sameValue(color, node.style.color) && strokeWidth === node.style.strokeWidth) return Result.succeed(document);
  return updateNode(document, id, (current) => current.type === "icon" ? { ...current, icon, style: { color, strokeWidth } } : current);
}
