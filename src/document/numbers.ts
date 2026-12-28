/** 0 以上の有限の数値か。 */
export function isNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** 正の有限の数値か。 */
export function isPositive(value: unknown): value is number {
  return isNonNegative(value) && value > 0;
}

/** 0 から 1 の数値か。 */
export function isRatio(value: unknown): value is number {
  return isNonNegative(value) && value <= 1;
}
