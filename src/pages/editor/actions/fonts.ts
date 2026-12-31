import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import { loadFontSubsetter } from "@/ipc/fontSubsetter.ts";
import { Result } from "@praha/byethrow";
import { addFont, removeFont, subsetFont } from "@/document/commands/index.ts";

/** 文書に埋め込むフォントの操作。 */
export function fontActions({ get, design, applyDocument, applyEdit, recordDocument, setError }: DocumentStore, loadSubsetter = loadFontSubsetter) {
  // 選んだ・ドロップしたフォントファイルを順に取り込み、1回の変更として残す（Undo 1回で戻る）。取り込めないファイルは理由を出して飛ばす。
  // 読み込みを待つ間の編集を残すため、すべて読み終えてから、その時点の文書へまとめて足す。
  async function importFonts(files: File[]) {
    const { documentSessionId } = get();
    const loaded = await Promise.all(files.map((file) => file.arrayBuffer().then((buffer) => new Uint8Array(buffer), () => null)));
    if (get().documentSessionId !== documentSessionId) {
      setError("フォントの読み込み中に文書が切り替わったため、取り込みを中止しました");
      return;
    }
    let current = design();
    const errors: string[] = [];
    files.forEach((file, index) => {
      const bytes = loaded[index];
      if (!bytes) { errors.push(`${file.name}: ファイルを読み取れません`); return; }
      const added = addFont(current, bytes);
      if (Result.isFailure(added)) { errors.push(`${file.name}: ${added.error.message}`); return; }
      current = added.value.document;
    });
    if (current !== design() && !recordDocument(current)) return;
    if (errors.length > 0) setError(errors.join("\n"));
  }

  // 部品を読み込む間の編集を残すため、読み終えた時点の文書のフォントを絞る。
  async function subset(id: string) {
    const { documentSessionId } = get();
    const subsetter = await loadSubsetter();
    if (get().documentSessionId !== documentSessionId) return;
    if (Result.isFailure(subsetter)) { setError(subsetter.error.message); return; }
    applyEdit(subsetFont(design(), id, subsetter.value));
  }

  return {
    onImport: (files: File[]) => { void importFonts(files); },
    onSubset: (id: string) => { void subset(id); },
    onRemove: (id: string) => applyDocument(removeFont(design(), id)),
  };
}
