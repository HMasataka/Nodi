import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import type { EditorSelection } from "@/pages/editor/hooks/useEditorDocument";
import { onPage } from "@/document/pages.ts";
import type { ShapeOperation } from "@/document/types.ts";
import { combineShapes, deleteNode, deleteNodes, duplicateNode, type LayerDirection, moveNodes, reorderNode, toggleFlip, toggleVisibility } from "@/document/commands/index.ts";
import { selectAllIds, toggleSelection } from "@/pages/editor/selection";

/** 選択中の要素とレイヤーの操作。 */
export function elementActions({ design, pageId, applyDocument, applyEdit, setSelectedId, setSelectedIds }: DocumentStore, { selectedId, selectedIds }: EditorSelection) {
  // 選択中の要素への操作は、対象がないときに false を返し、キーの既定の動作を止めない。
  function deleteSelected(): boolean {
    if (!selectedId) return false;
    const result = selectedIds.length > 1 ? deleteNodes(design(), selectedIds) : deleteNode(design(), selectedId);
    if (applyDocument(result)) setSelectedIds([]);
    return true;
  }

  function duplicateSelected(): boolean {
    if (!selectedId) return false;
    const created = applyEdit(duplicateNode(design(), selectedId));
    if (created) setSelectedId(created.node.id);
    return true;
  }

  function combineSelected(operation: ShapeOperation) {
    const created = applyEdit(combineShapes(design(), selectedIds, operation));
    if (created) setSelectedId(created.node.id);
  }

  // 表示の切り換え。複数を選んでいれば、1つでも表示中なら全部を隠し、全部が隠れていれば全部を表示する。
  function toggleVisible(ids: string[]): boolean {
    if (ids.length === 0) return false;
    applyDocument(toggleVisibility(design(), ids));
    return true;
  }

  // 反転の切り換え。選んでいる要素をそれぞれの中心で裏返す。
  function flip(ids: string[], axis: "x" | "y"): boolean {
    if (ids.length === 0) return false;
    applyDocument(toggleFlip(design(), ids, axis));
    return true;
  }

  function nudgeSelected(dx: number, dy: number): boolean {
    if (selectedIds.length === 0) return false;
    applyDocument(moveNodes(design(), selectedIds, dx, dy));
    return true;
  }

  function reorderLayer(id: string, direction: LayerDirection) {
    applyDocument(reorderNode(design(), id, direction));
  }

  function selectLayer(id: string, additive?: boolean) {
    if (additive) setSelectedIds((ids) => toggleSelection(ids, id));
    else setSelectedId(id);
  }

  return {
    selectLayer,
    reorderLayer,
    // レイヤーの目のボタン。選択には関わらず、押した行の要素だけを切り換える。
    toggleLayerVisible: (id: string) => { toggleVisible([id]); },
    edit: {
      deleteSelected, duplicateSelected, nudgeSelected, combineSelected,
      selectAll: () => setSelectedIds(selectAllIds(onPage(design(), pageId()), selectedIds)),
      clearSelection: (): boolean => { if (selectedIds.length === 0) return false; setSelectedIds([]); return true; },
      toggleSelectedVisible: (): boolean => toggleVisible(selectedIds),
      flipSelected: (axis: "x" | "y"): boolean => flip(selectedIds, axis),
    },
  };
}
