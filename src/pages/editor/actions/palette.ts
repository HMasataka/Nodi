import { activeAssets } from "@/document/deletedAssets.ts";
import { documentFiles } from "@/ipc/documentFiles";
import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import { numberedName } from "@/document/commands/naming.ts";
import { openDocumentFile } from "@/persistence/documentFile.ts";
import { Result } from "@praha/byethrow";
import { addPaletteColor, duplicatePaletteColor, importPalette, removePaletteColor, renamePaletteColor, setPaletteColor, setPaletteThemeColor } from "@/document/commands/index.ts";

/** パレットの色の操作。 */
export function paletteActions({ design, applyDocument, applyEdit, reportFailure, setError, withFileOperation }: DocumentStore) {
  // ほかの文書のパレットを取り込む。
  async function importFromFile() {
    const opened = await withFileOperation(() => openDocumentFile(documentFiles), () => Result.succeed(null));
    if (reportFailure(opened)) return;
    if (opened.value === null) return;
    const entries = activeAssets(opened.value.document.palette).map((item) => ({ name: item.name, color: item.color }));
    if (entries.length === 0) { setError("取り込み元のドキュメントにパレットがありません"); return; }
    applyEdit(importPalette(design(), entries));
  }

  return {
    onCreate: () => {
      applyEdit(addPaletteColor(design(), { name: numberedName("色", design().palette.map((item) => item.name)), color: "#000000" }));
    },
    onRename: (id: string, name: string) => applyDocument(renamePaletteColor(design(), id, name)),
    onRecolor: (id: string, color: string) => applyDocument(setPaletteColor(design(), id, color)),
    onDelete: (id: string) => applyDocument(removePaletteColor(design(), id)),
    onDuplicate: (id: string) => { applyEdit(duplicatePaletteColor(design(), id)); },
    onImport: () => { void importFromFile(); },
    onSetThemeColor: (id: string, theme: string, color: string | null) => applyDocument(setPaletteThemeColor(design(), id, theme, color)),
  };
}
