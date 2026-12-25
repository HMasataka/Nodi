import { Result } from "@praha/byethrow";

import type { Document } from "@/document/types.ts";
import { parseDocument, serializeDocument } from "@/persistence/format.ts";

export interface DocumentFileAccess {
  pickOpen(): Promise<string | null>;
  pickSave(defaultPath?: string): Promise<string | null>;
  read(path: string): Promise<string>;
  /** 画面で選ばずにパスで指定された文書を読む。絶対パスの `.nodi` ファイルだけを受け付ける。 */
  readAt(path: string): Promise<string>;
  write(path: string, contents: string): Promise<void>;
  /** 新しいファイルとして書く。同じ名前のファイルがあれば失敗し、上書きしない。 */
  create(path: string, contents: string): Promise<void>;
}

export interface SavedDocument { path: string; contents: string }

export interface OpenedDocument {
  path: string;
  document: Document;
  contents: string;
}

function fileError(action: string, error: unknown): Error {
  return new Error(`${action}: ${error instanceof Error ? error.message : String(error)}`);
}

function documentError(error: Error | readonly { message: string; path?: readonly unknown[] }[]): Error {
  if (error instanceof Error) return error;
  return new Error(error.map((issue) => {
    const path = issue.path?.map((segment) =>
      typeof segment === "object" && segment !== null && "key" in segment
        ? String(segment.key)
        : String(segment),
    ).join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  }).join("\n"));
}

export async function openDocumentFile(
  access: DocumentFileAccess,
): Promise<Result.Result<OpenedDocument | null, Error>> {
  const chosen = await Result.fn({
    try: () => access.pickOpen(),
    catch: (error) => fileError("ファイルを選択できません", error),
  })();
  if (Result.isFailure(chosen)) return chosen;
  const path = chosen.value;
  if (path === null) return Result.succeed(null);

  return readPathDocument(access, path);
}

export async function readDocumentContents(
  access: Pick<DocumentFileAccess, "read">,
  path: string,
): Promise<Result.Result<string, Error>> {
  return Result.fn({
    try: () => access.read(path),
    catch: (error) => fileError("ファイルを読み込めません", error),
  })();
}

export function parseDocumentContents(contents: string): Result.Result<Document, Error> {
  const parsed = parseDocument(contents);
  if (Result.isFailure(parsed)) return Result.fail(documentError(parsed.error));
  return parsed;
}

export async function readPathDocument(
  access: Pick<DocumentFileAccess, "read">,
  path: string,
): Promise<Result.Result<OpenedDocument, Error>> {
  const contents = await readDocumentContents(access, path);
  if (Result.isFailure(contents)) return contents;

  const parsed = parseDocumentContents(contents.value);
  if (Result.isFailure(parsed)) return Result.fail(parsed.error);
  return Result.succeed({ path, document: parsed.value, contents: contents.value });
}

export async function saveDocumentFile(
  access: DocumentFileAccess,
  document: Document,
  currentPath: string | null,
): Promise<Result.Result<string | null, Error>> {
  const serialized = serializeDocument(document);
  if (Result.isFailure(serialized)) return Result.fail(documentError(serialized.error));

  let path = currentPath;
  if (path === null) {
    const chosen = await Result.fn({
      try: () => access.pickSave("untitled.nodi"),
      catch: (error) => fileError("保存先を選択できません", error),
    })();
    if (Result.isFailure(chosen)) return chosen;
    path = chosen.value;
  }
  if (path === null) return Result.succeed(null);

  const written = await Result.fn({
    try: () => access.write(path, serialized.value),
    catch: (error) => fileError("ファイルを保存できません", error),
  })();
  if (Result.isFailure(written)) return written;
  return Result.succeed(path);
}

/** 新しいファイルに保存する。保存先の選択画面は出さない。 */
export async function createDocumentFile(
  access: DocumentFileAccess,
  document: Document,
  path: string,
): Promise<Result.Result<SavedDocument, Error>> {
  const serialized = serializeDocument(document);
  if (Result.isFailure(serialized)) return Result.fail(documentError(serialized.error));
  const created = await Result.fn({
    try: () => access.create(path, serialized.value),
    catch: (error) => fileError("ファイルを保存できません", error),
  })();
  if (Result.isFailure(created)) return created;
  return Result.succeed({ path, contents: serialized.value });
}

/** 開いているファイルに上書き保存する。ディスクの内容が編集の元にした内容 `baseContents` と違えば、上書きせずに失敗する。 */
export async function overwriteDocumentFile(
  access: DocumentFileAccess,
  document: Document,
  path: string,
  baseContents: string | null,
): Promise<Result.Result<SavedDocument, Error>> {
  const serialized = serializeDocument(document);
  if (Result.isFailure(serialized)) return Result.fail(documentError(serialized.error));
  const current = await readDocumentContents(access, path);
  if (Result.isFailure(current)) return current;
  if (current.value !== baseContents) {
    return Result.fail(new Error("ファイルがほかで変更されているため、保存していません。アプリで内容を確認するか、path で別の保存先を指定してください"));
  }
  const written = await Result.fn({
    try: () => access.write(path, serialized.value),
    catch: (error) => fileError("ファイルを保存できません", error),
  })();
  if (Result.isFailure(written)) return written;
  return Result.succeed({ path, contents: serialized.value });
}
