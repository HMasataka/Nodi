import { Result } from "@praha/byethrow";

import { hasIcon } from "@/document/iconLibrary.ts";
import { type Document, type Geometry, ICON_LIBRARIES, type IconLibrary } from "@/document/types.ts";
import { paletteReferenceIssue, validColor } from "@/document/colorRef.ts";

export function validateName(name: string): Result.Result<string, Error> {
  if (!name.trim()) return Result.fail(new Error("名前は空にできません"));
  return Result.succeed(name);
}

export function validateGeometry(geometry: Geometry): Result.Result<void, Error> {
  if (![geometry.x, geometry.y].every(Number.isFinite)) {
    return Result.fail(new Error("座標は有限の数値で指定してください"));
  }
  if (![geometry.width, geometry.height].every((value) => Number.isFinite(value) && value > 0)) {
    return Result.fail(new Error("幅と高さは正の有限の数値で指定してください"));
  }
  return Result.succeed();
}

/** アイコン集と名前が正しくなければ、その理由を返す。 */
export function iconIssue(library: unknown, icon: unknown): string | null {
  if (!ICON_LIBRARIES.includes(library as IconLibrary)) return `アイコン集が不正です: ${String(library)}（${ICON_LIBRARIES.join(", ")} のいずれか）`;
  if (typeof icon !== "string" || !hasIcon(library as IconLibrary, icon)) return `アイコンが見つかりません: ${String(library)}/${String(icon)}`;
  return null;
}

/** アイコンの色と線の太さが正しくなければ、その理由を返す。未指定の値は確かめない。 */
export function iconStyleIssue(document: Document, color: unknown, strokeWidth: unknown): string | null {
  if (color !== undefined && !validColor(color)) return "アイコンの色は #RRGGBB または #RRGGBBAA 形式、またはパレット参照で指定してください";
  if (strokeWidth !== undefined && !(typeof strokeWidth === "number" && Number.isFinite(strokeWidth) && strokeWidth > 0)) return "線の太さは正の有限値で指定してください";
  return paletteReferenceIssue(document, color);
}
