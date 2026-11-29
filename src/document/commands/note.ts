import { Result } from "@praha/byethrow";

import type { Document } from "@/document/types.ts";
import { findNode, updateNode } from "@/document/commands/tree.ts";

export interface NotePatch {
  content?: string;
  /** true にすると、重なるフレームの PNG 書き出しにも描く。 */
  exportable?: boolean;
}

/** メモの本文と、PNG 書き出しに含めるかを変える。指定しない項目は保つ。 */
export function setNote(document: Document, id: string, patch: NotePatch): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "note") return Result.fail(new Error(`メモが見つかりません: ${id}`));
  if (patch.content !== undefined && typeof patch.content !== "string") return Result.fail(new Error("本文は文字列で指定してください"));
  if (patch.exportable !== undefined && typeof patch.exportable !== "boolean") return Result.fail(new Error("exportable は真偽値で指定してください"));
  const content = patch.content ?? node.content;
  const exportable = patch.exportable ?? node.exportable;
  if (content === node.content && exportable === node.exportable) return Result.succeed(document);
  return updateNode(document, id, (current) => current.type === "note" ? { ...current, content, exportable } : current);
}
