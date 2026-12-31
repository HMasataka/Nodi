import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import { measureNode } from "@/rendering/measure.ts";
import { addPage, moveNodesToPage, movePage, removePage, renamePage } from "@/document/commands/index.ts";

/** ページの操作。`onSelect` は表示するページを替え、選択を外す。 */
export function pageActions({ get, design, applyDocument, applyEdit, showPage }: DocumentStore) {
  return {
    onSelect: showPage,
    onAdd: () => { const added = applyEdit(addPage(design())); if (added) showPage(added.page.id); },
    onRename: (id: string, name: string) => applyDocument(renamePage(design(), id, name)),
    onMove: (id: string, index: number) => applyDocument(movePage(design(), id, index)),
    onRemove: (id: string) => applyDocument(removePage(design(), id)),
    onMoveSelected: (page: string) => applyDocument(moveNodesToPage(design(), get().selectedIds, page, measureNode)),
  };
}
