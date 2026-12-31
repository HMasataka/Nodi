import { Result } from "@praha/byethrow";

import { documentNodes } from "@/document/documentNodes.ts";
import { hasIcon } from "@/document/iconLibrary.ts";
import { isPositive } from "@/document/numbers.ts";
import { overriddenNodes } from "@/document/overrides.ts";
import { type Document, type DocumentNode, type Geometry, ICON_LIBRARIES, type IconLibrary } from "@/document/types.ts";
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

/** アイコンの色と線の太さが正しくなければ、その理由を返す。未指定の値は確かめない。`current` は変える前の要素。 */
export function iconStyleIssue(document: Document, color: unknown, strokeWidth: unknown, current?: DocumentNode): string | null {
  if (color !== undefined && !validColor(color)) return "アイコンの色は #RRGGBB または #RRGGBBAA 形式、またはパレット参照で指定してください";
  if (strokeWidth !== undefined && !isPositive(strokeWidth)) return "線の太さは正の有限値で指定してください";
  return paletteReferenceIssue(document, color, current);
}

/**
 * 数値の変数の値（既定の値か、テーマごとの値）を `value` にすると、参照している要素が保存できない組み合わせになるなら、その理由を返す。
 * 上書きと組み合わせの差分は、定義の要素に重ねた結果で確かめる。
 */
export function numberVariableIssue(document: Document, variableId: string, value: number): string | null {
  const nodes = [...documentNodes(document), ...overriddenNodes(document)];
  for (const node of nodes) {
    const bordered = (node.type === "frame" || node.type === "rectangle") && Object.keys(node.style.border).length > 0;
    if (value === 0 && node.variableRefs?.fontSize === variableId) return "文字サイズから参照されている変数は 0 にできません";
    if (value !== 0 && node.variableRefs?.cornerRadius === variableId && bordered) {
      return "辺線のある要素の角丸から参照されている変数は 0 以外にできません";
    }
  }
  return null;
}
