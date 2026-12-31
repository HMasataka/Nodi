import { Result } from "@praha/byethrow";

import { errorMessage } from "@/document/errors.ts";

export const EXPORT_FORMATS = { png: { label: "PNG", type: "image/png" }, svg: { label: "SVG", type: "image/svg+xml" } } as const;
export type ExportFormat = keyof typeof EXPORT_FORMATS;

export interface ExportFileAccess {
  pickSave(defaultPath: string, format: ExportFormat): Promise<string | null>;
  write(path: string, bytes: Uint8Array): Promise<void>;
}

export async function saveExport(format: ExportFormat, access: ExportFileAccess, blob: Blob, defaultPath: string): Promise<Result.Result<string | null, Error>> {
  const { label, type } = EXPORT_FORMATS[format];
  if (blob.type !== type) return Result.fail(new Error(`${label} データが不正です`));
  const picked = await Result.fn({
    try: () => access.pickSave(defaultPath, format),
    catch: (error) => new Error(`保存先を選択できません: ${errorMessage(error)}`),
  })();
  if (Result.isFailure(picked)) return picked;
  if (picked.value === null) return Result.succeed(null);
  const path = picked.value;
  const data = await Result.fn({
    try: () => blob.arrayBuffer(),
    catch: (error) => new Error(`${label} を読み取れません: ${errorMessage(error)}`),
  })();
  if (Result.isFailure(data)) return data;
  const written = await Result.fn({
    try: () => access.write(path, new Uint8Array(data.value)),
    catch: (error) => new Error(`${label} を保存できません: ${errorMessage(error)}`),
  })();
  if (Result.isFailure(written)) return written;
  return Result.succeed(path);
}
