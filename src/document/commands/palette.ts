import { Result } from "@praha/byethrow";

import { isHexColor } from "@/document/colorRef.ts";
import { validateName } from "@/document/commands/validation.ts";
import { copyName, newItemId, uniqueId } from "@/document/commands/naming.ts";
import { type Document, type PaletteColor } from "@/document/types.ts";
import { findActiveAsset, pruneDeletedAssets } from "@/document/deletedAssets.ts";

export function addPaletteColor(
  document: Document,
  input: { name: string; color: string },
): Result.Result<{ document: Document; color: PaletteColor }, Error> {
  const name = validateName(input.name);
  if (Result.isFailure(name)) return name;
  if (!isHexColor(input.color)) return Result.fail(new Error("色は #RRGGBB または #RRGGBBAA 形式で指定してください"));
  const color: PaletteColor = { id: newItemId("pc_", document.palette), name: input.name, color: input.color };
  return Result.succeed({ document: { ...document, palette: [...document.palette, color] }, color });
}

export function renamePaletteColor(document: Document, id: string, name: string): Result.Result<Document, Error> {
  const validated = validateName(name);
  if (Result.isFailure(validated)) return validated;
  const target = findActiveAsset(document.palette, id);
  if (!target) return Result.fail(new Error(`パレットの色が見つかりません: ${id}`));
  if (target.name === name) return Result.succeed(document);
  return Result.succeed({ ...document, palette: document.palette.map((item) => item.id === id ? { ...item, name } : item) });
}

export function setPaletteColor(document: Document, id: string, color: string): Result.Result<Document, Error> {
  if (!isHexColor(color)) return Result.fail(new Error("色は #RRGGBB または #RRGGBBAA 形式で指定してください"));
  const target = findActiveAsset(document.palette, id);
  if (!target) return Result.fail(new Error(`パレットの色が見つかりません: ${id}`));
  if (target.color === color) return Result.succeed(document);
  return Result.succeed({ ...document, palette: document.palette.map((item) => item.id === id ? { ...item, color } : item) });
}

/** パレット色を削除する。使われていれば削除済みとして残し、テーマごとの表示を保つ。 */
export function removePaletteColor(document: Document, id: string): Result.Result<Document, Error> {
  if (!findActiveAsset(document.palette, id)) return Result.fail(new Error(`パレットの色が見つかりません: ${id}`));
  return Result.succeed(pruneDeletedAssets({ ...document, palette: document.palette.map((item) => item.id === id ? { ...item, deleted: true } : item) }));
}

export function duplicatePaletteColor(document: Document, id: string): Result.Result<{ document: Document; color: PaletteColor }, Error> {
  const source = findActiveAsset(document.palette, id);
  if (!source) return Result.fail(new Error(`パレットの色が見つかりません: ${id}`));
  const color: PaletteColor = { id: newItemId("pc_", document.palette), name: copyName(source.name, document.palette), color: source.color, ...(source.themes ? { themes: { ...source.themes } } : {}) };
  return Result.succeed({ document: { ...document, palette: [...document.palette, color] }, color });
}

/** 別文書のパレットを取り込む。すべての色へ新しい ID を割り当て、同名の色はそのまま許可する。 */
export function importPalette(document: Document, entries: { name: string; color: string }[]): Result.Result<{ document: Document; colors: PaletteColor[] }, Error> {
  for (const entry of entries) {
    if (Result.isFailure(validateName(entry.name))) return Result.fail(new Error("名前は空にできません"));
    if (!isHexColor(entry.color)) return Result.fail(new Error("色は #RRGGBB または #RRGGBBAA 形式で指定してください"));
  }
  const ids = new Set(document.palette.map((item) => item.id));
  const colors: PaletteColor[] = entries.map((entry) => ({ id: uniqueId("pc_", ids), name: entry.name, color: entry.color }));
  return Result.succeed({ document: { ...document, palette: [...document.palette, ...colors] }, colors });
}
