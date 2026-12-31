import { Result } from "@praha/byethrow";

import { createDocument } from "@/document/commands/index.ts";
import { createHistory } from "@/document/history.ts";
import type { Document } from "@/document/types.ts";
import { documentFiles } from "@/ipc/documentFiles";
import { type ConfirmationRequest, externalChangeConfirmation, UNSAVED_OPEN_CONFIRMATION } from "@/pages/editor/confirmation.ts";
import { createDocumentFile, openDocumentFile, overwriteDocumentFile, parseDocumentContents, readDocumentContents, readPathDocument, type SavedDocument, saveDocumentFile } from "@/persistence/documentFile";
import { type DocumentStore, isStateDirty } from "@/pages/editor/documentStore.ts";

/**
 * 文書を開く・保存する・読み直す操作。画面からの操作は失敗の理由を画面に出し、MCP からの操作（FromAgent）は結果を返す。
 * `syncRecovery` は、文書を替えたときと保存したときに、復元データを今の文書に合わせる。
 */
export function createDocumentFileOperations(editor: DocumentStore, confirm: (request: ConfirmationRequest) => Promise<boolean>, syncRecovery: () => void) {
  const isDirty = () => isStateDirty(editor.get());

  function replaceDocument(document: Document, file: { path: string; contents: string } | null) {
    editor.replace(createHistory(document, true), file);
    syncRecovery();
  }

  function finishSave(saved: SavedDocument, snapshot: Document) {
    editor.markFileSaved(saved, snapshot);
    syncRecovery();
  }

  // ドラッグやファイル操作の途中に届いた変更の通知。終わったときに、ディスクの内容を確かめ直す。
  let reloadPending = false;
  editor.subscribe(() => {
    const { preview, isBusy } = editor.get();
    if (!reloadPending || preview || isBusy) return;
    reloadPending = false;
    void reloadFromDisk();
  });

  async function reloadFromDisk() {
    const { preview, isBusy, file } = editor.get();
    if (!file) return;
    if (preview || isBusy) { reloadPending = true; return; }
    await editor.withFileOperation(() => reloadChangedFile(file.path), () => {});
  }

  async function reloadChangedFile(path: string) {
    const startedAt = editor.get().revision;
    const contents = await readDocumentContents(documentFiles, path);
    if (editor.reportFailure(contents, "外部の変更を読み込めませんでした")) return;
    if (contents.value === editor.get().file?.onDiskContents) return;
    editor.setOnDiskContents(contents.value);
    if (editor.get().revision !== startedAt) {
      editor.setError("外部の変更を読み込む間に編集されたため、現在のドキュメントを維持しました");
      return;
    }
    const parsed = parseDocumentContents(contents.value);
    if (editor.reportFailure(parsed, "外部で更新されたファイルを読み込めませんでした")) return;
    let changed = { document: parsed.value, contents: contents.value };
    if (isDirty()) {
      if (!await confirm(externalChangeConfirmation(path))) return;
      // 確認している間にファイルがさらに変わることがあるので、確認前に読んだ内容ではなく今の内容を読み込む。
      const latest = await readPathDocument(documentFiles, path);
      // 確認している間に編集されたときは、その編集を残す。
      if (editor.get().revision !== startedAt) {
        editor.setError("外部の変更を確認する間に編集されたため、現在のドキュメントを維持しました");
        return;
      }
      if (editor.reportFailure(latest, "外部で更新されたファイルを読み込めませんでした")) return;
      changed = latest.value;
    }
    replaceDocument(changed.document, { path, contents: changed.contents });
  }

  async function open() {
    if (editor.reportFailure(editor.ensureEditable())) return;
    if (editor.get().isBusy) return;
    if (isDirty() && editor.design().children.length > 0 && !await confirm(UNSAVED_OPEN_CONFIRMATION)) return;
    const startedAt = editor.get().revision;
    const result = await editor.withFileOperation(() => openDocumentFile(documentFiles), () => Result.succeed(null));
    if (editor.reportFailure(result)) return;
    if (result.value === null) return;
    if (editor.get().revision !== startedAt) { editor.setError("読み込み中に編集されたため、現在のドキュメントを維持しました"); return; }
    replaceDocument(result.value.document, result.value);
  }

  async function save() {
    if (editor.reportFailure(editor.ensureEditable())) return;
    await editor.withFileOperation(async () => {
      const snapshot = editor.design();
      const result = await saveDocumentFile(documentFiles, snapshot, editor.get().file?.path ?? null);
      if (editor.reportFailure(result)) return;
      if (result.value === null) return;
      finishSave(result.value, snapshot);
    }, () => {});
  }

  // MCP からの保存。画面で確認できないので、ほかのファイルや外部の変更を上書きする場合は必ずエラーで止める。
  async function saveFromAgent(path?: string): Promise<Result.Result<{ filePath: string; revisionId: string }, Error>> {
    const editable = editor.ensureEditable();
    if (Result.isFailure(editable)) return editable;
    return editor.withFileOperation(async () => {
      const { file, history } = editor.get();
      const snapshot = editor.design();
      const result = await writeFromAgent(snapshot, path, file);
      if (Result.isFailure(result)) return result;
      finishSave(result.value, snapshot);
      return Result.succeed({ filePath: result.value.path, revisionId: history.presentRevisionId });
    }, () => Result.fail(new Error("別のファイル操作が終わるまで保存できません")));
  }

  const switchWhileBusy = () => new Error("別のファイル操作が終わるまで文書を切り替えられません");

  // MCP から文書を切り替える前の確認。未保存の変更は、画面で確認せずに捨てない。
  function ensureReplaceable(): Result.Result<void, Error> {
    const editable = editor.ensureEditable();
    if (Result.isFailure(editable)) return editable;
    if (editor.get().isBusy) return Result.fail(switchWhileBusy());
    if (isDirty()) return Result.fail(new Error("未保存の変更があります。save_document で保存してから切り替えてください"));
    return Result.succeed();
  }

  function createFromAgent(): Result.Result<void, Error> {
    const replaceable = ensureReplaceable();
    if (Result.isFailure(replaceable)) return replaceable;
    replaceDocument(createDocument(), null);
    return Result.succeed();
  }

  async function openFromAgent(path: string): Promise<Result.Result<void, Error>> {
    const replaceable = ensureReplaceable();
    if (Result.isFailure(replaceable)) return replaceable;
    const loaded = await editor.withFileOperation(() => readPathDocument({ read: documentFiles.readAt }, path), () => Result.fail(switchWhileBusy()));
    if (Result.isFailure(loaded)) return loaded;
    // 読み込みを待つ間に編集されたときは、その編集を残す。
    const stillReplaceable = ensureReplaceable();
    if (Result.isFailure(stillReplaceable)) return stillReplaceable;
    replaceDocument(loaded.value.document, { path, contents: loaded.value.contents });
    return Result.succeed();
  }

  return { open, save, reloadFromDisk, saveFromAgent, createFromAgent, openFromAgent };
}

async function writeFromAgent(snapshot: Document, path: string | undefined, file: { path: string; baseContents: string } | null): Promise<Result.Result<SavedDocument, Error>> {
  if (path !== undefined) return createDocumentFile(documentFiles, snapshot, path);
  if (!file) return Result.fail(new Error("保存先がありません。path で保存先を指定してください"));
  return overwriteDocumentFile(documentFiles, snapshot, file.path, file.baseContents);
}
