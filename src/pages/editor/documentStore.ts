import { Result } from "@praha/byethrow";
import { documentPages, FIRST_PAGE, pageOf } from "@/document/pages.ts";

import { createStore } from "@/pages/editor/store.ts";
import type { Document } from "@/document/types.ts";
import { documentSessionInfo } from "@/agent/sessionBridge.ts";
import { commit, createHistory, type DocumentHistory, isDirty, markSaved, redo, undo } from "@/document/history.ts";
import { createDocument, findNode } from "@/document/commands/index.ts";

/** 開いているファイル。 */
interface OpenedFile {
  path: string;
  /** 最後に読み書きしたファイルの内容。外部の変更に気づくために比べる。 */
  onDiskContents: string;
  /** 編集中の文書の元にしたファイルの内容。外部の変更を取り込まなかったときも変えず、MCP からの保存で外部の変更を上書きしないために使う。 */
  baseContents: string;
}

export interface VariantSelection { componentId: string; values: Record<string, string> }

interface DocumentState {
  history: DocumentHistory;
  /** ドラッグなど、値を動かしている途中の文書。動かしていなければ null。 */
  preview: Document | null;
  selectedIds: string[];
  /** 表示しているページの ID。消えたページを指していれば、先頭のページを表示する。 */
  pageId: string;
  /** アセットで選んだ組み合わせ。要素を選んでいない間だけ持ち、右のプロパティでその組み合わせの差分を編集する。 */
  selectedVariant: VariantSelection | null;
  file: OpenedFile | null;
  /** 文書を開き直すたびに変わる ID。同じファイルを開き直しても変わり、保存や Undo では変わらない。 */
  documentSessionId: string;
  /** 文書が変わるたびに増える番号。待つ間に編集されたかを比べる。 */
  revision: number;
  /** ファイル操作の途中か。 */
  isBusy: boolean;
  error: string | null;
}

export const shownDocument = (state: DocumentState): Document => state.preview ?? state.history.present;
export const selectedIdOf = (state: DocumentState): string | null => state.selectedIds[state.selectedIds.length - 1] ?? null;
export const shownPageId = (state: DocumentState): string => {
  const pages = documentPages(shownDocument(state));
  return (pages.find((page) => page.id === state.pageId) ?? pages[0]).id;
};
export const isStateDirty = (state: DocumentState): boolean => isDirty(state.history, shownDocument(state));

function initialState(): DocumentState {
  return { history: createHistory(createDocument(), true), preview: null, selectedIds: [], pageId: FIRST_PAGE.id, selectedVariant: null, file: null,
    documentSessionId: crypto.randomUUID(), revision: 0, isBusy: false, error: null };
}

export type DocumentStore = ReturnType<typeof createDocumentStore>;

/** 編集中の文書と、文書を変える操作。どの操作もその場で状態を変えるので、続けて読むと変えた後の値になる。 */
export function createDocumentStore() {
  const store = createStore(initialState());
  const update = (patch: Partial<DocumentState>) => store.set({ ...store.get(), ...patch });
  const design = () => shownDocument(store.get());

  function setSelectedIds(next: string[] | ((ids: string[]) => string[])) {
    const { selectedIds: current, selectedVariant } = store.get();
    const selectedIds = typeof next === "function" ? next(current) : next;
    update({ selectedIds, pageId: selectionPage(design(), selectedIds), selectedVariant: selectedIds.length > 0 ? null : selectedVariant });
  }

  // 選んだ要素のあるページ。選んだ要素が必ず見えるよう、選択や文書を変えるたびに表示するページを合わせる。
  function selectionPage(document: Document, selectedIds: readonly string[]): string {
    const id = selectedIds[selectedIds.length - 1];
    return (id && pageOf(document, id)) ?? store.get().pageId;
  }

  // 選択を変えずに、表示するページだけを替える。
  function viewPage(pageId: string) { update({ pageId }); }

  function showPage(pageId: string) {
    if (!reportFailure(ensureEditable())) update({ pageId, selectedIds: [] });
  }

  function selectVariant(selectedVariant: VariantSelection) { update({ selectedIds: [], selectedVariant }); }

  function setError(error: string | null) { update({ error }); }

  function ensureEditable(): Result.Result<void, Error> {
    return store.get().preview ? Result.fail(new Error("ドラッグ中は他の編集やファイル操作を実行できません")) : Result.succeed();
  }

  // 失敗なら理由を画面に出し、true を返す。`context` は、何に失敗したかを理由の前に付けるときに渡す。
  function reportFailure<T>(result: Result.Result<T, Error>, context?: string): result is Result.Failure<Error> {
    if (Result.isSuccess(result)) return false;
    setError(context ? `${context}: ${result.error.message}` : result.error.message);
    return true;
  }

  // 編集を履歴に残す。ドラッグ中などで受け付けなかったときは、理由を表示して false を返す。
  function recordDocument(document: Document): boolean {
    if (reportFailure(ensureEditable())) return false;
    const { history, revision, selectedIds } = store.get();
    if (document === history.present) setError(null);
    else update({ history: commit(history, document), pageId: selectionPage(document, selectedIds), revision: revision + 1, error: null });
    return true;
  }

  function applyDocument(result: Result.Result<Document, Error>): boolean {
    if (reportFailure(result)) return false;
    return recordDocument(result.value);
  }

  // 文書と一緒に作ったものを返す編集を記録する。記録できたときだけ、その結果を返す。
  function applyEdit<T extends { document: Document }>(result: Result.Result<T, Error>): T | null {
    if (reportFailure(result)) return null;
    return recordDocument(result.value.document) ? result.value : null;
  }

  // 値を動かし始める。finishPreview を呼ぶまで、ほかの編集とファイル操作を受け付けない。
  function beginPreview() { update({ preview: design() }); }

  function previewDocument(document: Document) {
    update({ preview: document, revision: store.get().revision + 1, error: null });
  }

  // 値を動かしている途中の編集を、履歴に残さず見た目に出す。終えるときは finishPreview を呼ぶ。
  function previewEdit(result: Result.Result<Document, Error>) {
    if (!reportFailure(result)) previewDocument(result.value);
  }

  function finishPreview(changed: boolean) {
    const { history } = store.get();
    update({ history: changed ? commit(history, design()) : history, preview: null });
  }

  function stepHistory(direction: "undo" | "redo") {
    const { history, preview, selectedIds, revision } = store.get();
    const next = direction === "undo" ? undo(history) : redo(history);
    if (next === history) return;
    const remaining = selectedIds.filter((id) => !!findNode(next.present, id));
    update({ history: next, preview: preview && next.present, selectedIds: remaining, pageId: selectionPage(next.present, remaining), revision: revision + 1, error: null });
  }

  // 別の文書に替える。画面は文書ごとに作り直すので、前の文書のドラッグはここで終わる。
  function replace(history: DocumentHistory, file: { path: string; contents: string } | null) {
    update({ history, preview: null, selectedIds: [], pageId: documentPages(history.present)[0].id, selectedVariant: null, file: file && { path: file.path, onDiskContents: file.contents, baseContents: file.contents },
      documentSessionId: crypto.randomUUID(), revision: store.get().revision + 1, error: null });
  }

  // 書いた内容も記録し、自分の書き込みを外部の変更と取り違えないようにする。
  function markFileSaved({ path, contents }: { path: string; contents: string }, snapshot: Document) {
    update({ file: { path, onDiskContents: contents, baseContents: contents }, history: markSaved(store.get().history, snapshot), error: null });
  }

  function setOnDiskContents(onDiskContents: string) {
    const { file } = store.get();
    if (file) update({ file: { ...file, onDiskContents } });
  }

  // ファイル操作は1つずつ行う。別の操作の途中なら `whenBusy` の結果を返し、始めた操作は途中で例外が出ても必ず終わらせる。
  async function withFileOperation<T>(operation: () => Promise<T>, whenBusy: () => T): Promise<T> {
    if (store.get().isBusy) return whenBusy();
    update({ isBusy: true });
    try { return await operation(); }
    finally { update({ isBusy: false }); }
  }

  return {
    get: store.get,
    subscribe: store.subscribe,
    design,
    pageId: () => shownPageId(store.get()),
    viewPage, showPage,
    sessionInfo(ready = true) {
      const { documentSessionId, file } = store.get();
      return documentSessionInfo({ documentSessionId, filePath: file?.path ?? null }, ready);
    },
    setSelectedId: (id: string | null) => setSelectedIds(id ? [id] : []),
    setSelectedIds, selectVariant, setError, reportFailure, ensureEditable,
    recordDocument, applyDocument, applyEdit, beginPreview, previewDocument, previewEdit, finishPreview, stepHistory,
    replace, markFileSaved, setOnDiskContents, withFileOperation,
  };
}
