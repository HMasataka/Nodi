import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import { addTextStyle, duplicateTextStyle, removeTextStyle, type SharedTextStylePatch, updateTextStyle } from "@/document/commands/index.ts";

/** 文字スタイルの操作。 */
export function textStyleActions({ design, applyDocument, applyEdit }: DocumentStore) {
  return {
    onCreate: () => applyEdit(addTextStyle(design()))?.textStyle.id ?? null,
    onDuplicate: (id: string) => applyEdit(duplicateTextStyle(design(), id))?.textStyle.id ?? null,
    onRemove: (id: string) => applyDocument(removeTextStyle(design(), id)),
    onChange: (id: string, patch: SharedTextStylePatch) => applyDocument(updateTextStyle(design(), id, patch)),
  };
}
