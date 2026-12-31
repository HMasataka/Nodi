import type { Stroke, StrokeAlign, StrokeCap, StrokeJoin } from "@/document/types.ts";

export const DEFAULT_STROKE_CAP: StrokeCap = "butt";
export const DEFAULT_STROKE_JOIN: StrokeJoin = "miter";
/** 尖った角を面取りに切り替える、線の太さに対する角の長さの比。SVG の既定と同じで、PNG 書き出しもこの値にそろえる。 */
export const STROKE_MITER_LIMIT = 4;

type StrokedType = "frame" | "rectangle" | "ellipse" | "path";
export function defaultStrokeAlign(type: StrokedType): StrokeAlign {
  return type === "path" ? "center" : "inside";
}

/** 既定の位置・端・角を省いた線。文書には既定を書かず、内部でも省いた形を正とする。 */
export function canonicalStroke<T extends Stroke | null>(stroke: T, type: StrokedType): T {
  if (stroke === null) return stroke;
  const { cap, join, align, ...rest } = stroke;
  return { ...rest, ...(align === undefined || align === defaultStrokeAlign(type) ? {} : { align }), ...(cap === undefined || cap === DEFAULT_STROKE_CAP ? {} : { cap }), ...(join === undefined || join === DEFAULT_STROKE_JOIN ? {} : { join }) } as T;
}

/** 端か角を指定している線か。パス以外の線には指定できない。 */
export function hasStrokeShape(stroke: Stroke | null | undefined): boolean {
  return !!stroke && (stroke.cap !== undefined || stroke.join !== undefined);
}
