import { listen } from "@tauri-apps/api/event";
import type { Result } from "@praha/byethrow";
import { type Dispatch, type SetStateAction, useEffect, useRef } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

import type { AgentApi } from "@/agent/api";
import { FILE_METHODS } from "@/agent/contracts.ts";
import { dispatchCaptureRequest, dispatchFileRequest, dispatchSessionRequest, type DocumentFileActions, type DocumentSessionInfo, type SessionRequest } from "@/agent/sessionBridge.ts";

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

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let active = true;
    void listen<SessionRequest & { id: string }>("nodi:mcp-request", (event) => {
      const { id } = event.payload;
      const response = event.payload.method === "capture_canvas"
        ? dispatchCaptureRequest(() => sessionRef.current(), event.payload, captureRef.current)
        : FILE_METHODS.some((method) => method === event.payload.method)
          ? dispatchFileRequest(() => sessionRef.current(), event.payload, filesRef.current)
          : Promise.resolve(dispatchSessionRequest(apiRef.current, sessionRef.current(), event.payload));
      void response.then((value) => invoke("resolve_mcp_request", { id, response: value })).catch((error: unknown) => {
        setError(`MCP 応答に失敗しました: ${String(error)}`);
      });
    }).then((stop) => {
      if (active) unlisten = stop;
      else stop();
    }).catch((error: unknown) => setError(`MCP 接続に失敗しました: ${String(error)}`));
    return () => { active = false; unlisten?.(); };
  }, [setError]);
}
