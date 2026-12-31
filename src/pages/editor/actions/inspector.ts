import type { AgentApi } from "@/agent/api";
import { countRenderedTextLines } from "@/pages/editor/textIconMeasurement.ts";
import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import type { EditorSelection } from "@/pages/editor/hooks/useEditorDocument";
import type { elementActions } from "@/pages/editor/actions/elements.ts";
import { nodePropertyActions } from "@/pages/editor/actions/nodeProperties.ts";
import type { ShapeOperation } from "@/document/types.ts";
import { addTextStyleFrom, type Alignment, alignNodes, alignTextIcon, distributeNodes, type LayerDirection, type NotePatch, setMask, setNote, type SpacingAxis } from "@/document/commands/index.ts";

/** 選択中の要素を、プロパティで編集する操作。 */
export function inspectorActions(editor: DocumentStore, agentApi: AgentApi, { selected, selectedId, selectedIds }: EditorSelection, { edit, reorderLayer }: ReturnType<typeof elementActions>) {
  const { design, applyDocument, applyEdit, reportFailure } = editor;
  return {
    ...nodePropertyActions(editor, (change) => selected && change(design(), selected.id)),
    onRename: (name: string) => { if (selected) reportFailure(agentApi.rename(selected.id, name)); },
    onMask: (value: boolean) => { if (selected) applyDocument(setMask(design(), selected.id, value)); },
    onCreateTextStyle: () => { if (selected) applyEdit(addTextStyleFrom(design(), selected.id)); },
    onNote: (value: NotePatch) => { if (selected) applyDocument(setNote(design(), selected.id, value)); },
    onPreviewEnd: editor.finishPreview,
    onDuplicate: () => { edit.duplicateSelected(); },
    onDelete: () => { edit.deleteSelected(); },
    onReorder: (direction: LayerDirection) => { if (selectedId) reorderLayer(selectedId, direction); },
    onAlign: (alignment: Alignment) => applyDocument(alignNodes(design(), selectedIds, alignment)),
    onCombine: (operation: ShapeOperation) => { edit.combineSelected(operation); },
    onAlignTextIcon: () => applyDocument(alignTextIcon(design(), selectedIds, countRenderedTextLines)),
    onDistribute: (axis: SpacingAxis, mode: "equal" | number) => applyDocument(distributeNodes(design(), selectedIds, axis, mode)),
    onToggleVisible: () => { edit.toggleSelectedVisible(); },
    onFlip: (axis: "x" | "y") => { edit.flipSelected(axis); },
  };
}
