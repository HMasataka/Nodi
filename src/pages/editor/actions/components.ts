import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import type { EditorSelection } from "@/pages/editor/hooks/useEditorDocument";
import { nodePropertyActions } from "@/pages/editor/actions/nodeProperties.ts";
import { onPage } from "@/document/pages.ts";
import { overrideValueIssues } from "@/persistence/format.ts";
import { addComponentProperty, addComponentVariant, createComponent, createInstance, detachInstance, duplicateComponent, editComponentVariantOverride, editInstanceOverride, expandRepeat, fillSlot, removeComponent, removeComponentProperty, removeComponentVariant, renameComponent, resetComponentVariantOverride, resetInstanceOverride, resetSlot, setComponentSlot, setInstanceOverride, setInstanceVariant, setRepeat, updateComponentProperty } from "@/document/commands/index.ts";
import type { DocumentNode, InstanceOverride, Repeat } from "@/document/types";

/** コンポーネントの定義・インスタンス・上書きの操作。 */
export function componentActions(editor: DocumentStore, { selected, selectedId }: EditorSelection) {
  const { design, applyDocument, applyEdit, setSelectedId } = editor;

  function placeInstance(componentId: string) {
    const page = editor.pageId();
    const offset = (onPage(design(), page).children.length % 6) * 28;
    const created = applyEdit(createInstance(design(), { componentRef: componentId, page, x: 80 + offset, y: 80 + offset }));
    if (created) setSelectedId(created.node.id);
  }

  function detachSelected() {
    if (!selectedId) return;
    const created = applyEdit(detachInstance(design(), selectedId));
    if (created) setSelectedId(created.node.id);
  }

  // `paths` を省くと、上書きをすべて外す。
  function resetOverride(instanceId: string, childId: string, paths?: string[]) {
    applyDocument(resetInstanceOverride(design(), instanceId, childId, overrideValueIssues, paths));
  }

  /** インスタンス `instanceId` の子 `childId` の上書きを、ふだんのプロパティで編集する操作。 */
  function overrideInspector(instanceId: string, childId: string, base: DocumentNode) {
    return {
      ...nodePropertyActions(editor, (edit) => editInstanceOverride(design(), instanceId, childId, base, edit, overrideValueIssues)),
      onResetAll: () => resetOverride(instanceId, childId),
      onReset: (paths: string[]) => resetOverride(instanceId, childId, paths),
    };
  }

  /** コンポーネント `componentId` の組み合わせ `values` の、子 `childId` の差分を、ふだんのプロパティで編集する操作。 */
  function variantOverrideInspector(componentId: string, values: Record<string, string>, childId: string, base: DocumentNode) {
    return {
      ...nodePropertyActions(editor, (edit) => editComponentVariantOverride(design(), componentId, values, childId, base, edit, overrideValueIssues)),
      onResetAll: () => applyDocument(resetComponentVariantOverride(design(), componentId, values, childId, overrideValueIssues)),
      onReset: (paths: string[]) => applyDocument(resetComponentVariantOverride(design(), componentId, values, childId, overrideValueIssues, paths)),
    };
  }

  return {
    onCreateFromSelected: () => {
      if (selected?.type === "frame") applyEdit(createComponent(design(), { sourceId: selected.id, name: selected.name }));
    },
    onPlaceInstance: placeInstance,
    onRename: (componentId: string, name: string) => applyDocument(renameComponent(design(), componentId, name)),
    onDuplicate: (componentId: string) => { applyEdit(duplicateComponent(design(), componentId)); },
    onRemove: (componentId: string) => applyDocument(removeComponent(design(), componentId)),
    onSetOverride: (instanceId: string, childId: string, patch: InstanceOverride) => applyDocument(setInstanceOverride(design(), instanceId, childId, patch, overrideValueIssues)),
    onResetOverrideVisibility: (instanceId: string, childId: string) => resetOverride(instanceId, childId, ["visible"]),
    onFillSlot: (instanceId: string, key: string, nodeId: string) => applyDocument(fillSlot(design(), instanceId, key, [nodeId])),
    onResetSlot: (instanceId: string, key: string) => applyDocument(resetSlot(design(), instanceId, key)),
    onSetSlot: (componentId: string, nodeId: string, slot: boolean) => applyDocument(setComponentSlot(design(), componentId, nodeId, slot)),
    onDetach: detachSelected,
    onRepeat: (repeat: Repeat | null) => { if (selectedId) applyDocument(setRepeat(design(), selectedId, repeat, overrideValueIssues)); },
    onExpandRepeat: () => { if (selectedId) applyDocument(expandRepeat(design(), selectedId)); },
    onAddProperty: (componentId: string, name: string, values: string[]) => applyDocument(addComponentProperty(design(), componentId, name, values)),
    onUpdateProperty: (componentId: string, name: string, patch: { name?: string; values?: string[]; renames?: Record<string, string> }) =>
      applyDocument(updateComponentProperty(design(), componentId, name, patch)),
    onRemoveProperty: (componentId: string, name: string) => applyDocument(removeComponentProperty(design(), componentId, name)),
    onAddVariant: (componentId: string, values: Record<string, string>) => applyDocument(addComponentVariant(design(), componentId, values)),
    onRemoveVariant: (componentId: string, values: Record<string, string>) => applyDocument(removeComponentVariant(design(), componentId, values)),
    onSetInstanceVariant: (instanceId: string, values: Record<string, string>) => applyDocument(setInstanceVariant(design(), instanceId, values)),
    overrideInspector,
    variantOverrideInspector,
  };
}
