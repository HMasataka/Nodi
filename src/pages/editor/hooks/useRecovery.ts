import { isTauri } from "@tauri-apps/api/core";
import { Result } from "@praha/byethrow";
import { useEffect, useRef, useState } from "react";

import { createHistory } from "@/document/history.ts";
import { errorMessage } from "@/document/errors.ts";
import { recoveryFiles } from "@/ipc/recoveryFiles";
import type { RecoveryStatus } from "@/pages/editor/types";
import { useStore } from "@/pages/editor/store.ts";
import { clearRecoveryDraft, readRecoveryDraft, writeRecoveryDraft } from "@/persistence/recovery";
import { type DocumentStore, isStateDirty, shownDocument } from "@/pages/editor/documentStore.ts";

/** 未保存の文書の復元データ。起動時に読み、文書が変わるたびに書く。 */
export function useRecovery(editor: DocumentStore) {
  const [status, setStatus] = useState<RecoveryStatus>(() => isTauri() ? { kind: "checking" } : { kind: "none" });
  const queue = useRef(Promise.resolve());
  const state = useStore(editor);
  const { history, file } = state;
  const design = shownDocument(state);
  const sourcePath = file?.path ?? null;

  // 今の文書を、未保存なら復元データに書き、保存済みなら復元データを消す。
  function sync() {
    const current = editor.get();
    const draft = { document: shownDocument(current), sourcePath: current.file?.path ?? null };
    const write = isStateDirty(current) ? () => writeRecoveryDraft(recoveryFiles, draft) : () => clearRecoveryDraft(recoveryFiles);
    queue.current = queue.current.then(async () => { editor.reportFailure(await write()); })
      .catch((error: unknown) => { editor.setError(`復元データの処理に失敗しました: ${errorMessage(error)}`); });
  }

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void readRecoveryDraft(recoveryFiles).then((result) => {
      if (!active) return;
      if (Result.isFailure(result)) setStatus({ kind: "error", message: result.error.message });
      else setStatus(result.value ? { kind: "available", draft: result.value } : { kind: "none" });
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (isTauri() && status.kind === "none" && history.present === design) sync();
  }, [history, design, sourcePath, status.kind]);

  function restore() {
    if (status.kind !== "available") return;
    editor.replace(createHistory(status.draft.document), null);
    setStatus({ kind: "none" });
  }

  async function discard() {
    const result = await clearRecoveryDraft(recoveryFiles);
    if (Result.isFailure(result)) { setStatus({ kind: "error", message: result.error.message }); return; }
    setStatus({ kind: "none" });
    editor.setError(null);
  }

  return { status, sync, restore, discard };
}
