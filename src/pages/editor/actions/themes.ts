import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import { addTheme, removeTheme, renameTheme } from "@/document/commands/index.ts";

/** テーマの操作。 */
export function themeActions({ design, applyDocument, applyEdit }: DocumentStore) {
  return {
    onCreate: () => { applyEdit(addTheme(design())); },
    onRename: (from: string, to: string) => applyDocument(renameTheme(design(), from, to)),
    onRemove: (theme: string) => applyDocument(removeTheme(design(), theme)),
  };
}
