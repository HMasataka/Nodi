import { Result } from "@praha/byethrow";
import type { z } from "zod";

import type { AgentApi } from "@/agent/api.ts";
import type { FontSubsetter } from "@/document/fontSubset.ts";
import { agentInputs, type FileMethod } from "@/agent/contracts.ts";
import { dispatchAgentRequest, parseInput } from "@/agent/bridge.ts";

export interface DocumentSessionInfo {
  documentSessionId: string;
  filePath: string | null;
  documentName: string;
  ready: boolean;
}

/** 開いている文書の情報。`ready` は、復元データの確認が終わり、操作を受け付けられるか。 */
export function documentSessionInfo({ documentSessionId, filePath }: Pick<DocumentSessionInfo, "documentSessionId" | "filePath">, ready = true): DocumentSessionInfo {
  return { documentSessionId, filePath, ready, documentName: filePath?.split(/[\\/]/).pop() || "無題のドキュメント" };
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
  // 検査と編集を同じJSイベントで実行する。送信前の照会だけでは文書切替との競合を防げない。
  return sessionFailure(session, request) ?? dispatchAgentRequest(api, request.method, request.args);
}

/** 画像を返す操作。撮影や描画を待つため、ほかの操作と違って非同期に応答する。待つあいだに文書が切り替わったら、できた画像は返さない。 */
async function dispatchPictureRequest<Input>(schema: z.ZodType<Input>, getSession: () => DocumentSessionInfo, request: SessionRequest,
  picture: (input: Input) => Promise<Result.Result<unknown, Error>>) {
  const failure = sessionFailure(getSession(), request);
  if (failure) return failure;
  const input = parseInput(schema, request.args);
  if (Result.isFailure(input)) return { ok: false, error: input.error.message } as const;
  const result = await picture(input.value);
  if (Result.isFailure(result)) return { ok: false, error: result.error.message } as const;
  return sessionFailure(getSession(), request) ?? { ok: true, data: result.value } as const;
}

/** 編集画面の撮影。 */
export const dispatchCaptureRequest = (getSession: () => DocumentSessionInfo, request: SessionRequest,
  capture: (options: { frameId?: string; includeOverlays?: boolean }) => Promise<Result.Result<unknown, Error>>) =>
  dispatchPictureRequest(agentInputs.capture_canvas, getSession, request, capture);

/** フレームの PNG への書き出し。 */
export const dispatchExportRequest = (getSession: () => DocumentSessionInfo, request: SessionRequest, render: (options: { frameId: string }) => Promise<Result.Result<unknown, Error>>) =>
  dispatchPictureRequest(agentInputs.export_frame_png, getSession, request, render);

export interface DocumentFileActions {
  save(path?: string): Promise<Result.Result<{ filePath: string; revisionId: string }, Error>>;
  create(): Result.Result<void, Error>;
  open(path: string): Promise<Result.Result<void, Error>>;
}

/** 文書のファイル操作。文書を切り替える操作は、切り替え後の文書セッションを返す。 */
export async function dispatchFileRequest(getSession: () => DocumentSessionInfo, request: SessionRequest & { method: FileMethod }, files: DocumentFileActions) {
  const failure = sessionFailure(getSession(), request);
  if (failure) return failure;
  const result = await fileHandlers[request.method](getSession, request.args, files);
  if (Result.isFailure(result)) return { ok: false, error: result.error.message } as const;
  return { ok: true, data: result.value } as const;
}

type FileHandler = (getSession: () => DocumentSessionInfo, args: unknown, files: DocumentFileActions) => Promise<Result.Result<unknown, Error>>;

const fileHandlers: Record<FileMethod, FileHandler> = {
  async save_document(_getSession, args, files) {
    const input = parseInput(agentInputs.save_document, args);
    return Result.isSuccess(input) ? files.save(input.value.path) : input;
  },
  async new_document(getSession, args, files) {
    const input = parseInput(agentInputs.new_document, args);
    if (Result.isFailure(input)) return input;
    const created = files.create();
    return Result.isFailure(created) ? created : Result.succeed(getSession());
  },
  async open_document(getSession, args, files) {
    const input = parseInput(agentInputs.open_document, args);
    if (Result.isFailure(input)) return input;
    const opened = await files.open(input.value.path);
    return Result.isFailure(opened) ? opened : Result.succeed(getSession());
  },
};

/** 埋め込んだフォントの文字を絞る。部品の読み込みを待つため非同期に応答する。待つあいだに文書が切り替わったら何もしない。 */
export async function dispatchFontSubsetRequest(api: () => AgentApi, getSession: () => DocumentSessionInfo, request: SessionRequest, load: () => Promise<Result.Result<FontSubsetter, Error>>) {
  const failure = sessionFailure(getSession(), request);
  if (failure) return failure;
  const input = parseInput(agentInputs.subset_font, request.args);
  if (Result.isFailure(input)) return { ok: false, error: input.error.message } as const;
  const subsetter = await load();
  if (Result.isFailure(subsetter)) return { ok: false, error: subsetter.error.message } as const;
  const switched = sessionFailure(getSession(), request);
  if (switched) return switched;
  const reduced = api().subsetFont(input.value.id, subsetter.value);
  return Result.isFailure(reduced) ? { ok: false, error: reduced.error.message } as const : { ok: true, data: reduced.value } as const;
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
  const input = parseInput(agentInputs.add_image, request.args);
  if (Result.isFailure(input)) return { ok: false, error: input.error.message } as const;
  const { source, width, height, ...placement } = input.value;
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
