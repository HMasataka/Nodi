import { listen } from "@tauri-apps/api/event";
import type { Result } from "@praha/byethrow";
import { type Dispatch, type SetStateAction, useEffect, useRef } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

import type { AgentApi } from "@/agent/api";
import { decodeImage } from "@/ipc/imageFiles.ts";
import { errorMessage } from "@/document/errors.ts";
import { FILE_METHODS } from "@/agent/contracts.ts";
import { dispatchCaptureRequest, dispatchFileRequest, dispatchImageRequest, dispatchSessionRequest, type DocumentFileActions, type DocumentSessionInfo, type SessionRequest } from "@/agent/sessionBridge.ts";

const publishSession = (session: DocumentSessionInfo) => invoke<void>("set_document_session", { session });

export function useMcpBridge(agentApi: AgentApi, setError: Dispatch<SetStateAction<string | null>>, getSession: () => DocumentSessionInfo,
  captureCanvas: (options: { frameId?: string; includeOverlays?: boolean }) => Promise<Result.Result<unknown, Error>>, fileActions: DocumentFileActions) {
  const apiRef = useRef(agentApi);
  const sessionRef = useRef(getSession);
  const captureRef = useRef(captureCanvas);
  const filesRef = useRef(fileActions);
  apiRef.current = agentApi;
  sessionRef.current = getSession;
  captureRef.current = captureCanvas;
  filesRef.current = fileActions;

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
      const session = () => sessionRef.current();
      if (request.method === "capture_canvas") return dispatchCaptureRequest(session, request, captureRef.current);
      if (request.method === "add_image") return dispatchImageRequest(() => apiRef.current, session, request, decodeImage);
      if (FILE_METHODS.some((method) => method === request.method)) return dispatchFileRequest(session, request, filesRef.current);
      return dispatchSessionRequest(apiRef.current, session(), request);
    }
    void listen<SessionRequest & { id: string }>("nodi:mcp-request", (event) => {
      const { id } = event.payload;
      void respond(event.payload).then(async (value) => {
        // 文書を切り替えた応答を受けた側がすぐに選び直せるよう、再描画を待たずに先に知らせる。
        await publishSession(sessionRef.current());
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
