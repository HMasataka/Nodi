import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import { addSpacingToken, removeSpacingToken, renameSpacingToken, setSpacingToken } from "@/document/commands/index.ts";

/** 余白トークンの操作。 */
export function spacingActions({ design, applyDocument, applyEdit }: DocumentStore) {
  return {
    onCreate: (name: string, value: number) => applyEdit(addSpacingToken(design(), name, value))?.token.id ?? null,
    onRename: (id: string, name: string) => applyDocument(renameSpacingToken(design(), id, name)),
    onValue: (id: string, value: number) => applyDocument(setSpacingToken(design(), id, value)),
    onRemove: (id: string) => applyDocument(removeSpacingToken(design(), id)),
  };
}
