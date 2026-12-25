import { Result } from "@praha/byethrow";

import { fileSizeIssue } from "../src/document/fileSize.ts";
import { MAX_IMAGE_FILE_BYTES } from "../src/document/types.ts";

const SVG_START = /^﻿?\s*(?:<\?xml[^]*?\?>\s*)?(?:<!--[^]*?-->\s*|<!DOCTYPE[^>[]*(?:\[[^\]]*\]\s*)?>\s*)*<svg[\s>]/i;

/** 画像の形式を、拡張子ではなくファイルの中身から見分ける。 */
function imageMimeType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return SVG_START.test(bytes.toString("utf8")) ? "image/svg+xml" : null;
}

export function imageDataUri(bytes: Buffer): Result.Result<string, Error> {
  const issue = fileSizeIssue("画像", bytes.length, MAX_IMAGE_FILE_BYTES);
  if (issue) return Result.fail(new Error(issue));
  const mimeType = imageMimeType(bytes);
  if (!mimeType) return Result.fail(new Error("PNG、JPEG、WEBP、SVG の画像を指定してください"));
  return Result.succeed(`data:${mimeType};base64,${bytes.toString("base64")}`);
}
