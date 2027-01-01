import { Result } from "@praha/byethrow";

import { errorMessage } from "@/document/errors.ts";
import { fileSizeIssue } from "@/document/fileSize.ts";
import { MAX_IMAGE_FILE_BYTES, MAX_IMAGE_SOURCE_LENGTH } from "@/document/types.ts";

const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/svg+xml"]);

/** @internal */
export function validateImageFile(file: { type: string; size: number }): Result.Result<void, Error> {
  if (!allowedTypes.has(file.type)) return Result.fail(new Error("PNG、JPEG、WEBP、SVG の画像を選んでください"));
  const issue = fileSizeIssue("画像", file.size, MAX_IMAGE_FILE_BYTES);
  return issue ? Result.fail(new Error(issue)) : Result.succeed();
}

export async function readImageFile(file: File): Promise<Result.Result<string, Error>> {
  const validated = validateImageFile(file);
  if (Result.isFailure(validated)) return validated;
  const loaded = await Result.fn({
    try: () => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("データの形式が不正です"));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    }),
    catch: (error) => new Error(`画像を読み取れません: ${errorMessage(error)}`),
  })();
  if (Result.isFailure(loaded)) return loaded;
  if (loaded.value.length > MAX_IMAGE_SOURCE_LENGTH) return Result.fail(new Error("画像データが大きすぎます"));
  const decoded = await decodeImage(loaded.value);
  if (Result.isFailure(decoded)) return decoded;
  return loaded;
}

/** 画像を表示できるか確かめ、元の大きさを返す。 */
export async function decodeImage(source: string): Promise<Result.Result<{ width: number; height: number }, Error>> {
  return Result.fn({
    try: () => new Promise<{ width: number; height: number }>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => reject();
      image.src = source;
    }),
    catch: () => new Error("画像を表示できません"),
  })();
}
