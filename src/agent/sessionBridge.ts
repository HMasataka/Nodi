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

type ImageSize = { width: number; height: number };

// 省いた大きさは、元の画像の縦横比で決める。
function placedImageSize(natural: ImageSize, width?: number, height?: number): Result.Result<ImageSize, Error> {
  if (width !== undefined && height !== undefined) return Result.succeed({ width, height });
  if (!(natural.width > 0 && natural.height > 0)) return Result.fail(new Error("画像の大きさが分からないため、width と height を指定してください"));
  if (width !== undefined) return Result.succeed({ width, height: width * natural.height / natural.width });
  if (height !== undefined) return Result.succeed({ width: height * natural.width / natural.height, height });
  return Result.succeed(natural);
}

/** 画像要素の追加。表示できるかの確認を待つため非同期に応答する。待つあいだに文書が切り替わったら追加しない。 */
export async function dispatchImageRequest(api: () => AgentApi, getSession: () => DocumentSessionInfo, request: SessionRequest,
  decode: (source: string) => Promise<Result.Result<ImageSize, Error>>) {
  const failure = sessionFailure(getSession(), request);
  if (failure) return failure;
  const parsed = agentInputs.add_image.safeParse(request.args);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message } as const;
  const { source, width, height, ...placement } = parsed.data;
  const natural = await decode(source);
  if (Result.isFailure(natural)) return { ok: false, error: natural.error.message } as const;
  const size = placedImageSize(natural.value, width, height);
  if (Result.isFailure(size)) return { ok: false, error: size.error.message } as const;
  const switched = sessionFailure(getSession(), request);
  if (switched) return switched;
  const added = api().add({ type: "image", source, ...placement, ...size.value });
  if (Result.isFailure(added)) return { ok: false, error: added.error.message } as const;
  // 画像のデータは大きいので、結果には入れない（get_element で取得できる）。
  const { source: _, ...element } = added.value;
  return { ok: true, data: { ...element, naturalWidth: natural.value.width, naturalHeight: natural.value.height } } as const;
}
