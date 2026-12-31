import { Result } from "@praha/byethrow";
import { type FrameImage, renderFrameImage } from "@/export/framePng.ts";
import { useRef, useState } from "react";

import { captureWebview } from "@/ipc/webviewCapture.ts";
import { createDocumentFileOperations } from "@/pages/editor/documentFileOperations.ts";
import { findNode } from "@/document/commands/index.ts";
import { MAX_CAPTURE_EDGE } from "@/agent/contracts.ts";
import { measureNode } from "@/rendering/measure.ts";
import { useConfirmation } from "@/pages/editor/hooks/useConfirmation.ts";
import { useExternalChanges } from "@/pages/editor/hooks/useExternalChanges.ts";
import { useMcpBridge } from "@/pages/editor/hooks/useMcpBridge";
import { useRecovery } from "@/pages/editor/hooks/useRecovery.ts";
import { useStore } from "@/pages/editor/store.ts";
import { browserCaptureEnvironment, type CanvasCaptureSource, createCanvasCapture } from "@/pages/editor/canvasCapture.ts";
import { createAgentApi, type FocusedViewport } from "@/agent/api";
import { createDocumentStore, isStateDirty, selectedIdOf, shownDocument, shownPageId } from "@/pages/editor/documentStore.ts";

const unavailableCanvas = () => Result.fail(new Error("キャンバスを表示できません"));

export type EditorSession = ReturnType<typeof useEditorDocument>;
export type EditorSelection = Pick<EditorSession["state"], "selected" | "selectedId" | "selectedIds">;

/**
 * 開いている文書。`state` は描画に使う今の値、`editor` は文書を変える操作、`files` はファイル操作、`canvas` はキャンバスが登録する表示の操作。
 * 同じイベントの中で変えた直後の値を読むときは、`state` ではなく `editor` から読む。
 */
export function useEditorDocument() {
  const [editor] = useState(createDocumentStore);
  const { confirmation, confirm } = useConfirmation();
  const recovery = useRecovery(editor);
  const [files] = useState(() => createDocumentFileOperations(editor, confirm, recovery.sync));
  // キャンバスを表示している間だけ、キャンバスが入れる。
  const focusElementRef = useRef<((id: string) => Result.Result<FocusedViewport, Error>) | null>(null);
  const canvasCaptureRef = useRef<Pick<CanvasCaptureSource, "view" | "showFrame"> | null>(null);
  const [captureCanvas] = useState(() => createCanvasCapture(
    { view: () => canvasCaptureRef.current?.view() ?? null, showFrame: (id) => canvasCaptureRef.current?.showFrame(id) ?? unavailableCanvas(), revisionId: () => editor.get().history.presentRevisionId },
    browserCaptureEnvironment(captureWebview)));
  // 描いている間に編集されても、描き始めたときの文書とリビジョンを返す。
  const [exportFrame] = useState(() => async ({ frameId }: { frameId: string }) => {
    const { present, presentRevisionId } = editor.get().history;
    return Result.map((image: FrameImage) => ({ ...image, frameId, revisionId: presentRevisionId }))(await renderFrameImage(present, frameId, MAX_CAPTURE_EDGE));
  });
  const [agentApi] = useState(() => createAgentApi({
    getDocument: editor.design,
    getHistory: () => editor.get().history,
    getSelectedId: () => selectedIdOf(editor.get()),
    getPage: editor.pageId,
    apply: editor.recordDocument,
    canEdit: editor.ensureEditable,
    focus: (id) => focusElementRef.current?.(id) ?? unavailableCanvas(),
    measure: measureNode,
  }));

  const current = useStore(editor);
  const { history, selectedIds, selectedVariant, isBusy, error, documentSessionId } = current;
  const design = shownDocument(current);
  const selectedId = selectedIdOf(current);
  const selected = selectedId ? findNode(design, selectedId) : undefined;
  const filePath = current.file?.path ?? null;

  useExternalChanges(filePath, files.reloadFromDisk, editor.setError);
  useMcpBridge(agentApi, editor.setError, () => editor.sessionInfo(recovery.status.kind === "none"), captureCanvas, exportFrame,
    { save: files.saveFromAgent, create: files.createFromAgent, open: files.openFromAgent });

  return {
    state: { history, design, pageId: shownPageId(current), selectedId, selectedIds, selected, selectedVariant, filePath, isBusy, isDirty: isStateDirty(current), error, documentSessionId },
    editor, files, agentApi, recovery, confirmation,
    isDialogOpen: confirmation !== null || recovery.status.kind !== "none",
    canvas: { focusElementRef, canvasCaptureRef },
  };
}
