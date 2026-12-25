const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** 文書の値として同じか。オブジェクトのキーの順番は区別せず、値が undefined のキーは、ないものとして扱う。 */
export function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!isObject(left) || !isObject(right) || Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left) && Array.isArray(right) && left.length !== right.length) return false;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => sameValue(left[key], right[key]));
}
