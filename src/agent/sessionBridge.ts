import { Result } from "@praha/byethrow";

import type { AgentApi } from "@/agent/api.ts";
import { agentInputs } from "@/agent/contracts.ts";
import { dispatchAgentRequest } from "@/agent/bridge.ts";

export interface DocumentSessionInfo {
  documentSessionId: string;
  filePath: string | null;
  documentName: string;
  ready: boolean;
}

// 文書を開き直したら同じファイルでも別セッション。保存やUndoではIDを変えない。
export function createDocumentSession() {
  let documentSessionId = crypto.randomUUID();
  let filePath: string | null = null;
  return {
    replace(path: string | null) { documentSessionId = crypto.randomUUID(); filePath = path; },
    saved(path: string) { filePath = path; },
    info(ready = true): DocumentSessionInfo {
      return { documentSessionId, filePath, ready, documentName: filePath?.split(/[\\/]/).pop() || "無題のドキュメント" };
    },
  };
}

export interface SessionRequest { method: string; args: unknown; documentSessionId?: string }

function sessionFailure(session: DocumentSessionInfo, request: SessionRequest) {
  if (request.documentSessionId !== session.documentSessionId) {
    return { ok: false, code: "document_changed", error: "文書が切り替わりました。list_instancesで確認し、select_instanceで選び直してください" } as const;
  }
  if (!session.ready) return { ok: false, error: "復元データの確認が完了するまで操作できません" } as const;
  return null;
}

export function dispatchSessionRequest(api: AgentApi, session: DocumentSessionInfo, request: SessionRequest) {
  if (request.method === "get_instance_info") return { ok: true, data: session };
  // 検査と編集を同じJSイベントで実行する。送信前の照会だけでは文書切替との競合を防げない。
  return sessionFailure(session, request) ?? dispatchAgentRequest(api, request.method, request.args);
}

/** 編集画面の撮影。OS の撮影を待つため、ほかの操作と違って非同期に応答する。待つあいだに文書が切り替わったら、撮った画像は返さない。 */
export async function dispatchCaptureRequest(getSession: () => DocumentSessionInfo, request: SessionRequest,
  capture: (options: { frameId?: string; includeOverlays?: boolean }) => Promise<Result.Result<unknown, Error>>) {
  const failure = sessionFailure(getSession(), request);
  if (failure) return failure;
  const parsed = agentInputs.capture_canvas.safeParse(request.args);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const result = await capture(parsed.data);
  if (Result.isFailure(result)) return { ok: false, error: result.error.message } as const;
  return sessionFailure(getSession(), request) ?? { ok: true, data: result.value } as const;
}

export interface DocumentFileActions {
  save(path?: string): Promise<Result.Result<{ filePath: string; revisionId: string }, Error>>;
  create(): Result.Result<void, Error>;
  open(path: string): Promise<Result.Result<void, Error>>;
}

/** 文書のファイル操作。文書を切り替える操作は、切り替え後の文書セッションを返す。 */
export async function dispatchFileRequest(getSession: () => DocumentSessionInfo, request: SessionRequest, files: DocumentFileActions) {
  const failure = sessionFailure(getSession(), request);
  if (failure) return failure;
  const result = await runFileRequest(getSession, request, files);
  if (Result.isFailure(result)) return { ok: false, error: result.error.message } as const;
  return { ok: true, data: result.value } as const;
}

async function runFileRequest(getSession: () => DocumentSessionInfo, request: SessionRequest, files: DocumentFileActions): Promise<Result.Result<unknown, Error>> {
  if (request.method === "save_document") {
    const parsed = agentInputs.save_document.safeParse(request.args);
    return parsed.success ? files.save(parsed.data.path) : Result.fail(new Error(parsed.error.issues[0].message));
  }
  if (request.method === "new_document") {
    const parsed = agentInputs.new_document.safeParse(request.args);
    if (!parsed.success) return Result.fail(new Error(parsed.error.issues[0].message));
    const created = files.create();
    return Result.isFailure(created) ? created : Result.succeed(getSession());
  }
  const parsed = agentInputs.open_document.safeParse(request.args);
  if (!parsed.success) return Result.fail(new Error(parsed.error.issues[0].message));
  const opened = await files.open(parsed.data.path);
  return Result.isFailure(opened) ? opened : Result.succeed(getSession());
}
