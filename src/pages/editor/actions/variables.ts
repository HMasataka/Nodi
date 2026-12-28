import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import type { VariableType } from "@/document/types";
import { addVariable, duplicateVariable, removeVariable, renameVariable, setFontVariable, setNumberVariable, setNumberVariableTheme } from "@/document/commands/index.ts";

/** 変数の操作。 */
export function variableActions({ design, applyDocument, applyEdit }: DocumentStore) {
  return {
    onCreate: (type: VariableType) => { applyEdit(addVariable(design(), { type })); },
    onRename: (id: string, name: string) => applyDocument(renameVariable(design(), id, name)),
    onDuplicate: (id: string) => { applyEdit(duplicateVariable(design(), id)); },
    onRemove: (id: string) => applyDocument(removeVariable(design(), id)),
    onSetNumber: (id: string, value: number) => applyDocument(setNumberVariable(design(), id, value)),
    onSetNumberTheme: (id: string, theme: string, value: number | null) => applyDocument(setNumberVariableTheme(design(), id, theme, value)),
    onSetFont: (id: string, patch: { family?: string; weight?: number }) => applyDocument(setFontVariable(design(), id, patch)),
  };
}
