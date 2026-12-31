import { listen } from "@tauri-apps/api/event";
import type { Result } from "@praha/byethrow";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useEffectEvent } from "react";

import type { AgentApi } from "@/agent/api";
import { decodeImage } from "@/ipc/imageFiles.ts";
import { errorMessage } from "@/document/errors.ts";
import { loadFontSubsetter } from "@/ipc/fontSubsetter.ts";
import { ASYNC_METHODS, type AsyncMethod, type FileMethod } from "@/agent/contracts.ts";
import { dispatchCaptureRequest, dispatchExportRequest, dispatchFileRequest, dispatchFontSubsetRequest, dispatchImageRequest, dispatchSessionRequest, type DocumentFileActions, type DocumentSessionInfo, type SessionRequest } from "@/agent/sessionBridge.ts";

const publishSession = (session: DocumentSessionInfo) => invoke<void>("set_document_session", { session });

export function useMcpBridge(agentApi: AgentApi, setError: (message: string) => void, getSession: () => DocumentSessionInfo,
  captureCanvas: (options: { frameId?: string; includeOverlays?: boolean }) => Promise<Result.Result<unknown, Error>>, exportFrame: (options: { frameId: string }) => Promise<Result.Result<unknown, Error>>, fileActions: DocumentFileActions) {
  // 要求は画面の描き直しと関係なく届き、待っている間にも画面が変わるので、使うたびに最新のものを読む。
  const currentApi = useEffectEvent(() => agentApi);
  const currentSession = useEffectEvent(getSession);
  const currentCapture = useEffectEvent(() => captureCanvas);
  const currentExport = useEffectEvent(() => exportFrame);
  const currentFiles = useEffectEvent(() => fileActions);

  // 開いている文書の情報をアプリに知らせておく。画面が処理中でも、アプリは存在の確認に答えられる。
  const { documentSessionId, filePath, documentName, ready } = getSession();
  useEffect(() => {
    if (!isTauri()) return;
    publishSession({ documentSessionId, filePath, documentName, ready }).catch((error: unknown) => setError(`MCP 接続に失敗しました: ${errorMessage(error)}`));
  }, [setError, documentSessionId, filePath, documentName, ready]);

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let active = true;
    async function respond(request: SessionRequest) {
      const session = () => currentSession();
      const file = (method: FileMethod) => () => dispatchFileRequest(session, { ...request, method }, currentFiles());
      const handlers: Record<AsyncMethod, () => Promise<unknown>> = {
        capture_canvas: () => dispatchCaptureRequest(session, request, currentCapture()),
        export_frame_png: () => dispatchExportRequest(session, request, currentExport()),
        add_image: () => dispatchImageRequest(() => currentApi(), session, request, decodeImage),
        subset_font: () => dispatchFontSubsetRequest(() => currentApi(), session, request, loadFontSubsetter),
        save_document: file("save_document"),
        new_document: file("new_document"),
        open_document: file("open_document"),
      };
      const method = ASYNC_METHODS.find((item) => item === request.method);
      return method ? handlers[method]() : dispatchSessionRequest(currentApi(), session(), request);
    }
    void listen<SessionRequest & { id: string }>("nodi:mcp-request", (event) => {
      const { id } = event.payload;
      void respond(event.payload).then(async (value) => {
        // 文書を切り替えた応答を受けた側がすぐに選び直せるよう、再描画を待たずに先に知らせる。
        await publishSession(currentSession());
        await invoke("resolve_mcp_request", { id, response: value });
      }).catch((error: unknown) => {
        setError(`MCP 応答に失敗しました: ${errorMessage(error)}`);
      });
    }).then((stop) => {
      if (active) unlisten = stop;
      else stop();
    }).catch((error: unknown) => setError(`MCP 接続に失敗しました: ${errorMessage(error)}`));
    return () => { active = false; unlisten?.(); };
  }, [setError]);
}
