import { isRatio } from "@/document/numbers.ts";
import { validColor } from "@/document/colorRef.ts";
import { type Color, type Fill, type LinearFill, MIN_PATTERN_SPACING, PATTERN_KINDS, type PatternFill, type RadialFill, type TextColor } from "@/document/types.ts";

export const DEFAULT_LINEAR_FILL: LinearFill = {
  type: "linear", start: { x: 0, y: 0 }, end: { x: 1, y: 0 },
  stops: [{ position: 0, color: "#ffffff" }, { position: 1, color: "#000000" }],
};
export const DEFAULT_RADIAL_FILL: RadialFill = {
  type: "radial", center: { x: 0.5, y: 0.5 }, radius: 0.5,
  stops: [{ position: 0, color: "#ffffff" }, { position: 1, color: "#000000" }],
};

export const DEFAULT_PATTERN_FILL: PatternFill = { type: "pattern", pattern: "lines", spacing: 16, size: 1, angle: 0, color: "#000000", background: null };

export function gradientOf(fill: Fill): LinearFill | RadialFill | null {
  return fill !== null && typeof fill === "object" && (fill.type === "linear" || fill.type === "radial") ? fill : null;
}

/** 1色しか使えない所で、文字の色の代わりに使う色。グラデーションでは最初の色。 */
export function solidTextColor(color: TextColor): Color {
  return typeof color === "object" && color.type !== "palette" ? color.stops[0].color : color;
}

export function validTextColor(value: unknown): value is TextColor {
  return validFill(value) && value !== null && (validColor(value) || gradientOf(value) !== null);
}

const point = (value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === 2 && isRatio((value as Record<string, unknown>).x) && isRatio((value as Record<string, unknown>).y);

export function validFill(value: unknown): value is Fill {
  if (value === null) return true;
  if (validColor(value)) return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const fill = value as Record<string, unknown>;
  if (fill.type === "pattern") {
    return Object.keys(fill).sort().join() === "angle,background,color,pattern,size,spacing,type" && PATTERN_KINDS.includes(fill.pattern as never) &&
      Number.isFinite(fill.spacing) && Number(fill.spacing) >= MIN_PATTERN_SPACING && Number.isFinite(fill.size) && Number(fill.size) > 0 && Number.isFinite(fill.angle) &&
      validColor(fill.color) && (fill.background === null || validColor(fill.background));
  }
  if (fill.type === "linear") {
    if (Object.keys(fill).sort().join() !== "end,start,stops,type" || !point(fill.start) || !point(fill.end) ||
      ((fill.start as LinearFill["start"]).x === (fill.end as LinearFill["end"]).x &&
        (fill.start as LinearFill["start"]).y === (fill.end as LinearFill["end"]).y)) return false;
  } else if (fill.type === "radial") {
    if (Object.keys(fill).sort().join() !== "center,radius,stops,type" || !point(fill.center) || !isRatio(fill.radius) || fill.radius === 0) return false;
  } else return false;
  if (!Array.isArray(fill.stops) || fill.stops.length < 2) return false;
  const stops = fill.stops as LinearFill["stops"];
  return stops.every((stop, index) => stop && typeof stop === "object" && !Array.isArray(stop) &&
    Object.keys(stop).sort().join() === "color,position" && isRatio(stop.position) && validColor(stop.color) &&
    (index === 0 || stops[index - 1].position <= stop.position));
}
