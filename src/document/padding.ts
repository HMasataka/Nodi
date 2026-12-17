import { type Padding, PADDING_SIDES } from "@/document/types.ts";

export function uniformPadding(value: number): Padding {
  return { top: value, right: value, bottom: value, left: value };
}

/** 4辺が同じ値ならその値、辺ごとに違うなら null。 */
export function uniformPaddingValue(padding: Padding): number | null {
  return PADDING_SIDES.every((side) => padding[side] === padding.top) ? padding.top : null;
}

export function samePadding(first: Padding, second: Padding): boolean {
  return PADDING_SIDES.every((side) => first[side] === second[side]);
}

export function isValidPadding(value: unknown): value is Padding {
  if (typeof value !== "object" || value === null) return false;
  const keys = Object.keys(value);
  return keys.length === PADDING_SIDES.length && PADDING_SIDES.every((side) => {
    const sideValue = (value as Record<string, unknown>)[side];
    return typeof sideValue === "number" && Number.isFinite(sideValue) && sideValue >= 0;
  });
}

/** 数値（全辺共通）か4辺の指定を、4辺の余白にそろえる。数値でも4辺でもなければ null。 */
export function toPadding(value: unknown): Padding | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? uniformPadding(value) : null;
  return isValidPadding(value) ? { top: value.top, right: value.right, bottom: value.bottom, left: value.left } : null;
}

/** 保存・MCP で返す形。4辺が同じなら数値に畳む。 */
export function compactPadding(padding: Padding): number | Padding {
  return uniformPaddingValue(padding) ?? padding;
}
