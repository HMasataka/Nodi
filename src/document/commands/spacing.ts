import { Result } from "@praha/byethrow";

import { mapDocumentNodes } from "@/document/documentNodes.ts";
import { mapDocumentOverrides } from "@/document/overrides.ts";
import { uniformPadding } from "@/document/padding.ts";
import { validateName } from "@/document/commands/validation.ts";
import type { Document, SpacingToken } from "@/document/types.ts";

function validValue(value: number) { return typeof value === "number" && Number.isFinite(value) && value >= 0; }

export function addSpacingToken(document: Document, name: string, value: number): Result.Result<{ document: Document; token: SpacingToken }, Error> {
  const validated = validateName(name);
  if (Result.isFailure(validated)) return validated;
  if (!validValue(value)) return Result.fail(new Error("余白値は0以上の有限なpx値で指定してください"));
  const ids = new Set(document.spacing.map((token) => token.id));
  let id = `sp_${crypto.randomUUID()}`;
  while (ids.has(id)) id = `sp_${crypto.randomUUID()}`;
  const token = { id, name, value };
  return Result.succeed({ document: { ...document, spacing: [...document.spacing, token] }, token });
}

export function renameSpacingToken(document: Document, id: string, name: string): Result.Result<Document, Error> {
  const validated = validateName(name);
  if (Result.isFailure(validated)) return validated;
  const token = document.spacing.find((item) => item.id === id);
  if (!token) return Result.fail(new Error(`余白値が見つかりません: ${id}`));
  return Result.succeed(token.name === name ? document : { ...document, spacing: document.spacing.map((item) => item.id === id ? { ...item, name } : item) });
}

export function setSpacingToken(document: Document, id: string, value: number): Result.Result<Document, Error> {
  if (!validValue(value)) return Result.fail(new Error("余白値は0以上の有限なpx値で指定してください"));
  const token = document.spacing.find((item) => item.id === id);
  if (!token) return Result.fail(new Error(`余白値が見つかりません: ${id}`));
  return Result.succeed(token.value === value ? document : { ...document, spacing: document.spacing.map((item) => item.id === id ? { ...item, value } : item) });
}

export function removeSpacingToken(document: Document, id: string): Result.Result<Document, Error> {
  const token = document.spacing.find((item) => item.id === id);
  if (!token) return Result.fail(new Error(`余白値が見つかりません: ${id}`));
  const value = token.value;
  // 参照を、外す前の値の直接指定に置き換える。
  const detach = <T extends { paddingRef?: unknown; gapRef?: unknown }>(item: T): T => {
    if (item.paddingRef !== id && item.gapRef !== id) return item;
    const { paddingRef, gapRef, ...rest } = item;
    return { ...rest, ...(paddingRef === id ? { padding: uniformPadding(value) } : paddingRef === undefined ? {} : { paddingRef }),
      ...(gapRef === id ? { gap: value } : gapRef === undefined ? {} : { gapRef }) } as T;
  };
  const detached = mapDocumentOverrides(mapDocumentNodes(document, (node) => node.type === "frame" ? detach(node) : node), detach);
  return Result.succeed({ ...detached, spacing: document.spacing.filter((item) => item.id !== id) });
}
