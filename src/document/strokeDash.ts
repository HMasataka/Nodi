import { MAX_STROKE_DASH_LENGTH } from "@/document/types.ts";

/** 破線の指定が正しくなければ、その理由を返す。すべて 0 の並びは線が描かれないので拒否する。 */
export function strokeDashIssue(dash: unknown): string | null {
  if (!Array.isArray(dash) || dash.length === 0 || dash.length > MAX_STROKE_DASH_LENGTH) return `破線は 1〜${MAX_STROKE_DASH_LENGTH} 個の長さで指定してください`;
  if (!dash.every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0)) return "破線の長さは 0 以上の有限の数値で指定してください";
  if (dash.every((value) => value === 0)) return "破線の長さをすべて 0 にはできません";
  return null;
}
