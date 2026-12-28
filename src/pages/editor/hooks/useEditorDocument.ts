import { isTauri } from "@tauri-apps/api/core";
import { Result } from "@praha/byethrow";
import { useEffect, useRef, useState } from "react";

import { captureWebview } from "@/ipc/webviewCapture.ts";
import { createDocumentSession } from "@/agent/sessionBridge.ts";
import type { Document } from "@/document/types";
import { documentFiles } from "@/ipc/documentFiles";
import { documentWatch } from "@/ipc/documentWatch";
import { errorMessage } from "@/document/errors.ts";
import { measureNode } from "@/rendering/measure.ts";
import { recoveryFiles } from "@/ipc/recoveryFiles";
import type { RecoveryStatus } from "@/pages/editor/types";
import { useMcpBridge } from "@/pages/editor/hooks/useMcpBridge";
import { browserCaptureEnvironment, type CanvasCaptureSource, createCanvasCapture } from "@/pages/editor/canvasCapture.ts";
import { clearRecoveryDraft, readRecoveryDraft, writeRecoveryDraft } from "@/persistence/recovery";
import { commit, createHistory, isDirty as isDocumentDirty, markSaved, redo, undo } from "@/document/history";
import { type ConfirmationRequest, externalChangeConfirmation, UNSAVED_OPEN_CONFIRMATION } from "@/pages/editor/confirmation.ts";
import { createAgentApi, type FocusedViewport } from "@/agent/api";
import { createDocument, findNode } from "@/document/commands/index.ts";
import { createDocumentFile, openDocumentFile, overwriteDocumentFile, parseDocumentContents, readDocumentContents, readPathDocument, type SavedDocument, saveDocumentFile } from "@/persistence/documentFile";

function watchFailure(error: unknown): string {
  return `ファイルの変更を監視できないため、ほかのアプリでの変更は反映されません: ${errorMessage(error)}`;
}

export function useEditorDocument() {
  const [mcpSession] = useState(createDocumentSession);
  const [history, setHistory] = useState(() => createHistory(createDocument(), true));
  const historyRef = useRef(history);
  const [design, setDesign] = useState<Document>(history.present);
  const designRef = useRef(design);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedId = selectedIds[selectedIds.length - 1] ?? null;
  function setSelectedId(id: string | null) { setSelectedIds(id ? [id] : []); }
  const [error, setError] = useState<string | null>(null);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [documentSession, setDocumentSession] = useState(0);
  const revision = useRef(0);
  const previewActive = useRef(false);
  const fileOperation = useRef(false);
  const filePathRef = useRef<string | null>(null);
  const onDiskContentRef = useRef<string | null>(null);
  // 編集中の文書の元にしたファイルの内容。外部の変更を取り込まなかったときも変えず、MCP からの保存で外部の変更を上書きしないために使う。
  const baseContentsRef = useRef<string | null>(null);
  const onExternalChangeRef = useRef<() => void>(() => {});
  const [confirmation, setConfirmation] = useState<(ConfirmationRequest & { resolve(answer: boolean): void }) | null>(null);
  const confirming = useRef(false);
  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatus>(() => isTauri() ? { kind: "checking" } : { kind: "none" });
  const recoveryQueue = useRef(Promise.resolve());
  const focusElementRef = useRef<(id: string) => Result.Result<FocusedViewport, Error>>(() => Result.fail(new Error("キャンバスを表示できません")));
  const canvasCaptureRef = useRef<Pick<CanvasCaptureSource, "view" | "showFrame">>({ view: () => null, showFrame: () => Result.fail(new Error("キャンバスを表示できません")) });
  const [captureCanvas] = useState(() => createCanvasCapture(
    { view: () => canvasCaptureRef.current.view(), showFrame: (id) => canvasCaptureRef.current.showFrame(id), revisionId: () => historyRef.current.presentRevisionId },
    browserCaptureEnvironment(captureWebview)));
  const selected = selectedId ? findNode(design, selectedId) : undefined;
  const isDirty = isDocumentDirty(history, design);
  const isDialogOpen = confirmation !== null || recoveryStatus.kind !== "none";

  function ensureEditable(): Result.Result<void, Error> {
    return previewActive.current ? Result.fail(new Error("ドラッグ中は他の編集やファイル操作を実行できません")) : Result.succeed();
  }

  // 失敗なら理由を画面に出し、true を返す。`context` は、何に失敗したかを理由の前に付けるときに渡す。
  function reportFailure<T>(result: Result.Result<T, Error>, context?: string): result is Result.Failure<Error> {
    if (Result.isSuccess(result)) return false;
    setError(context ? `${context}: ${result.error.message}` : result.error.message);
    return true;
  }

  function beginPreview() { previewActive.current = true; }

  function queueRecovery(action: () => Promise<Result.Result<void, Error>>) {
    recoveryQueue.current = recoveryQueue.current.then(async () => {
      reportFailure(await action());
    }).catch((error: unknown) => { setError(`復元データの処理に失敗しました: ${errorMessage(error)}`); });
  }

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void readRecoveryDraft(recoveryFiles).then((result) => {
      if (!active) return;
      if (Result.isFailure(result)) setRecoveryStatus({ kind: "error", message: result.error.message });
      else setRecoveryStatus(result.value ? { kind: "available", draft: result.value } : { kind: "none" });
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!isTauri() || recoveryStatus.kind !== "none" || history.present !== design) return;
    if (isDocumentDirty(history, design)) {
      queueRecovery(() => writeRecoveryDraft(recoveryFiles, { document: design, sourcePath: filePath }));
    } else {
      queueRecovery(() => clearRecoveryDraft(recoveryFiles));
    }
  }, [history, design, filePath, recoveryStatus.kind]);

  function restoreRecovery() {
    if (recoveryStatus.kind !== "available") return;
    const next = createHistory(recoveryStatus.draft.document);
    historyRef.current = next;
    setHistory(next);
    designRef.current = next.present;
    setDesign(next.present);
    applyFilePath(null);
    baseContentsRef.current = null;
    mcpSession.replace(null);
    startDocumentSession();
    setSelectedIds([]);
    revision.current += 1;
    setRecoveryStatus({ kind: "none" });
    setError(null);
  }

  async function discardRecovery() {
    const result = await clearRecoveryDraft(recoveryFiles);
    if (Result.isFailure(result)) { setRecoveryStatus({ kind: "error", message: result.error.message }); return; }
    setRecoveryStatus({ kind: "none" });
    setError(null);
  }

  function applyFilePath(path: string | null) {
    filePathRef.current = path;
    setFilePath(path);
  }

  // 画面は文書ごとに作り直すので、前の文書のドラッグはここで終わる。
  function startDocumentSession() {
    previewActive.current = false;
    setDocumentSession((value) => value + 1);
  }

  function replaceDocument(document: Document, path: string | null, contents: string | null) {
    const next = createHistory(document, true);
    historyRef.current = next;
    setHistory(next);
    designRef.current = document;
    setDesign(document);
    applyFilePath(path);
    onDiskContentRef.current = contents;
    baseContentsRef.current = contents;
    mcpSession.replace(path);
    startDocumentSession();
    setSelectedIds([]);
    revision.current += 1;
    setError(null);
    queueRecovery(() => clearRecoveryDraft(recoveryFiles));
  }

  async function reloadFromDisk() {
    if (previewActive.current) return;
    const path = filePathRef.current;
    if (!path) return;
    await withFileOperation(() => reloadChangedFile(path), () => {});
  }

  async function reloadChangedFile(path: string) {
    const startedAt = revision.current;
    const contents = await readDocumentContents(documentFiles, path);
    if (reportFailure(contents, "外部の変更を読み込めませんでした")) return;
    if (contents.value === onDiskContentRef.current) return;
    onDiskContentRef.current = contents.value;
    if (revision.current !== startedAt) {
      setError("外部の変更を読み込む間に編集されたため、現在のドキュメントを維持しました");
      return;
    }
    const parsed = parseDocumentContents(contents.value);
    if (reportFailure(parsed, "外部で更新されたファイルを読み込めませんでした")) return;
    let changed = { document: parsed.value, contents: contents.value };
    if (isDocumentDirty(historyRef.current, designRef.current)) {
      if (!await confirm(externalChangeConfirmation(path))) return;
      // 確認している間にファイルがさらに変わることがあるので、確認前に読んだ内容ではなく今の内容を読み込む。
      const latest = await readPathDocument(documentFiles, path);
      // 確認している間に編集されたときは、その編集を残す。
      if (revision.current !== startedAt) {
        setError("外部の変更を確認する間に編集されたため、現在のドキュメントを維持しました");
        return;
      }
      if (reportFailure(latest, "外部で更新されたファイルを読み込めませんでした")) return;
      changed = latest.value;
    }
    replaceDocument(changed.document, path, changed.contents);
  }

  onExternalChangeRef.current = () => { void reloadFromDisk(); };

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let active = true;
    documentWatch.onChange(() => onExternalChangeRef.current())
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      })
      .catch((error: unknown) => { if (active) setError(watchFailure(error)); });
    return () => { active = false; unlisten?.(); };
  }, []);

  useEffect(() => {
    if (!isTauri() || !filePath) return;
    let active = true;
    documentWatch.start(filePath).catch((error: unknown) => { if (active) setError(watchFailure(error)); });
    return () => {
      active = false;
      documentWatch.stop().catch(() => {
        // 止められなくても困らない。次の監視を始めるときに前の監視は止まり、通知が届いても今のファイルの内容と比べてから扱う。
      });
    };
  }, [filePath]);

  // 編集を履歴に残す。ドラッグ中などで受け付けなかったときは、理由を表示して false を返す。
  function recordDocument(document: Document): boolean {
    const editable = ensureEditable();
    if (reportFailure(editable)) return false;
    if (document === designRef.current) { setError(null); return true; }
    const next = commit(historyRef.current, document);
    historyRef.current = next;
    setHistory(next);
    designRef.current = document;
    setDesign(document);
    revision.current += 1;
    setError(null);
    return true;
  }

  const agentApi = createAgentApi({
    getDocument: () => designRef.current,
    getHistory: () => historyRef.current,
    getSelectedId: () => selectedId,
    apply: recordDocument,
    canEdit: ensureEditable,
    focus: (id) => focusElementRef.current(id),
    measure: measureNode,
  });
  useMcpBridge(agentApi, setError, () => mcpSession.info(recoveryStatus.kind === "none"), captureCanvas, { save: saveFromAgent, create: createFromAgent, open: openFromAgent });

  function applyDocument(result: Result.Result<Document, Error>): boolean {
    if (reportFailure(result)) return false;
    return recordDocument(result.value);
  }

  // 文書と一緒に作ったものを返す編集を記録する。記録できたときだけ、その結果を返す。
  function applyEdit<T extends { document: Document }>(result: Result.Result<T, Error>): T | null {
    if (reportFailure(result)) return null;
    return recordDocument(result.value.document) ? result.value : null;
  }

  function previewDocument(document: Document) {
    designRef.current = document;
    setDesign(document);
    revision.current += 1;
    setError(null);
  }

  // 値を動かしている途中の編集を、履歴に残さず見た目に出す。終えるときは finishPreview を呼ぶ。
  function previewEdit(result: Result.Result<Document, Error>) {
    if (reportFailure(result)) return;
    beginPreview();
    previewDocument(result.value);
  }

  function finishPreview(changed: boolean) {
    previewActive.current = false;
    if (changed) {
      const next = commit(historyRef.current, designRef.current);
      historyRef.current = next;
      setHistory(next);
    } else {
      designRef.current = historyRef.current.present;
      setDesign(historyRef.current.present);
    }
  }

  function stepHistory(direction: "undo" | "redo") {
    const next = direction === "undo" ? undo(historyRef.current) : redo(historyRef.current);
    if (next === historyRef.current) return;
    historyRef.current = next;
    setHistory(next);
    designRef.current = next.present;
    setDesign(next.present);
    setSelectedIds((ids) => ids.filter((id) => !!findNode(next.present, id)));
    revision.current += 1;
    setError(null);
  }

  // 確認のダイアログを開き、選んだ操作を返す。ダイアログを開いている間に重ねて開いたときは取り消し扱いにする。
  function confirm(request: ConfirmationRequest): Promise<boolean> {
    if (confirming.current) return Promise.resolve(false);
    confirming.current = true;
    return new Promise((resolve) => setConfirmation({ ...request, resolve: (answer) => {
      confirming.current = false;
      setConfirmation(null);
      resolve(answer);
    } }));
  }

  // ファイル操作は1つずつ行う。別の操作の途中なら `whenBusy` の結果を返し、始めた操作は途中で例外が出ても必ず終わらせる。
  async function withFileOperation<T>(operation: () => Promise<T>, whenBusy: () => T): Promise<T> {
    if (fileOperation.current) return whenBusy();
    fileOperation.current = true;
    setIsBusy(true);
    try { return await operation(); }
    finally {
      fileOperation.current = false;
      setIsBusy(false);
    }
  }

  async function openFile() {
    const editable = ensureEditable();
    if (reportFailure(editable)) return;
    if (fileOperation.current) return;
    if (isDocumentDirty(historyRef.current, designRef.current) && designRef.current.children.length > 0 && !await confirm(UNSAVED_OPEN_CONFIRMATION)) return;
    const startedAt = revision.current;
    const result = await withFileOperation(() => openDocumentFile(documentFiles), () => Result.succeed(null));
    if (reportFailure(result)) return;
    if (result.value === null) return;
    if (revision.current !== startedAt) { setError("読み込み中に編集されたため、現在のドキュメントを維持しました"); return; }
    replaceDocument(result.value.document, result.value.path, result.value.contents);
  }

  async function saveFile() {
    const editable = ensureEditable();
    if (reportFailure(editable)) return;
    await withFileOperation(async () => {
      const snapshot = designRef.current;
      const result = await saveDocumentFile(documentFiles, snapshot, filePath);
      if (reportFailure(result)) return;
      if (result.value === null) return;
      finishSave(result.value, snapshot);
    }, () => {});
  }

  function finishSave({ path, contents }: SavedDocument, snapshot: Document) {
    applyFilePath(path);
    // 自分の書き込みを外部の変更と取り違えないよう、書いた内容を記録する。
    onDiskContentRef.current = contents;
    baseContentsRef.current = contents;
    mcpSession.saved(path);
    const next = markSaved(historyRef.current, snapshot);
    historyRef.current = next;
    setHistory(next);
    setError(null);
    const current = designRef.current;
    queueRecovery(() => isDocumentDirty(next, current)
      ? writeRecoveryDraft(recoveryFiles, { document: current, sourcePath: path })
      : clearRecoveryDraft(recoveryFiles));
  }

  // MCP からの保存。画面で確認できないので、ほかのファイルや外部の変更を上書きする場合は必ずエラーで止める。
  async function saveFromAgent(path?: string): Promise<Result.Result<{ filePath: string; revisionId: string }, Error>> {
    const editable = ensureEditable();
    if (Result.isFailure(editable)) return editable;
    return withFileOperation(async () => {
      const currentPath = filePathRef.current;
      if (path === undefined && currentPath === null) return Result.fail(new Error("保存先がありません。path で保存先を指定してください"));
      const snapshot = designRef.current;
      const revisionId = historyRef.current.presentRevisionId;
      const result = path !== undefined
        ? await createDocumentFile(documentFiles, snapshot, path)
        : await overwriteDocumentFile(documentFiles, snapshot, currentPath!, baseContentsRef.current);
      if (Result.isFailure(result)) return result;
      finishSave(result.value, snapshot);
      return Result.succeed({ filePath: result.value.path, revisionId });
    }, () => Result.fail(new Error("別のファイル操作が終わるまで保存できません")));
  }

  const switchWhileBusy = () => new Error("別のファイル操作が終わるまで文書を切り替えられません");

  // MCP から文書を切り替える前の確認。未保存の変更は、画面で確認せずに捨てない。
  function ensureReplaceable(): Result.Result<void, Error> {
    const editable = ensureEditable();
    if (Result.isFailure(editable)) return editable;
    if (fileOperation.current) return Result.fail(switchWhileBusy());
    if (isDocumentDirty(historyRef.current, designRef.current)) return Result.fail(new Error("未保存の変更があります。save_document で保存してから切り替えてください"));
    return Result.succeed();
  }

  function createFromAgent(): Result.Result<void, Error> {
    const replaceable = ensureReplaceable();
    if (Result.isFailure(replaceable)) return replaceable;
    replaceDocument(createDocument(), null, null);
    return Result.succeed();
  }

  async function openFromAgent(path: string): Promise<Result.Result<void, Error>> {
    const replaceable = ensureReplaceable();
    if (Result.isFailure(replaceable)) return replaceable;
    const loaded = await withFileOperation(() => readPathDocument({ read: documentFiles.readAt }, path), () => Result.fail(switchWhileBusy()));
    if (Result.isFailure(loaded)) return loaded;
    // 読み込みを待つ間に編集されたときは、その編集を残す。
    const stillReplaceable = ensureReplaceable();
    if (Result.isFailure(stillReplaceable)) return stillReplaceable;
    replaceDocument(loaded.value.document, path, loaded.value.contents);
    return Result.succeed();
  }

  return {
    history, design, designRef, documentSession, selectedId, selectedIds, setSelectedId, setSelectedIds, selected,
    error, setError, filePath, isBusy, isDirty, agentApi, confirmation, isDialogOpen, recoveryStatus, restoreRecovery, discardRecovery, focusElementRef, canvasCaptureRef,
    reportFailure, recordDocument, applyDocument, applyEdit, beginPreview, previewDocument, previewEdit, finishPreview, stepHistory, withFileOperation, openFile, saveFile, saveFromAgent, createFromAgent, openFromAgent, mcpSession,
  };
}
