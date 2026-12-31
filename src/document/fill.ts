import { isRatio } from "@/document/numbers.ts";
import { validColor } from "@/document/colorRef.ts";
import { type Color, type ConicFill, type Fill, type LinearFill, MIN_PATTERN_SPACING, type Paint, PATTERN_KINDS, type PatternFill, type RadialFill, type SolidOrGradient } from "@/document/types.ts";

export const DEFAULT_LINEAR_FILL: LinearFill = {
  type: "linear", start: { x: 0, y: 0 }, end: { x: 1, y: 0 },
  stops: [{ position: 0, color: "#ffffff" }, { position: 1, color: "#000000" }],
};
export const DEFAULT_RADIAL_FILL: RadialFill = {
  type: "radial", center: { x: 0.5, y: 0.5 }, radius: 0.5,
  stops: [{ position: 0, color: "#ffffff" }, { position: 1, color: "#000000" }],
};

export const DEFAULT_CONIC_FILL: ConicFill = {
  type: "conic", center: { x: 0.5, y: 0.5 }, angle: 0,
  stops: [{ position: 0, color: "#ffffff" }, { position: 1, color: "#000000" }],
};

export const DEFAULT_PATTERN_FILL: PatternFill = { type: "pattern", pattern: "lines", spacing: 16, size: 1, angle: 0, color: "#000000", background: null };

export function gradientOf(paint: SolidOrGradient): LinearFill | RadialFill | null;
export function gradientOf(paint: Paint): LinearFill | RadialFill | ConicFill | null;
export function gradientOf(paint: Paint): LinearFill | RadialFill | ConicFill | null {
  return typeof paint === "object" && (paint.type === "linear" || paint.type === "radial" || paint.type === "conic") ? paint : null;
}

/** 塗りを、上に描くものから順に並べる。 */
export function fillPaints(fill: Fill): readonly Paint[] {
  if (fill === null) return [];
  return Array.isArray(fill) ? fill : [fill];
}

/** 塗りの並びを、文書に持つ形にする。 */
export function fillOf(paints: readonly Paint[]): Fill {
  return paints.length > 1 ? [...paints] : paints[0] ?? null;
}

/** 1色しか使えない所で、線や文字の色の代わりに使う色。グラデーションでは最初の色。 */
export function solidColor(color: SolidOrGradient): Color {
  return typeof color === "object" && color.type !== "palette" ? color.stops[0].color : color;
}

export function validSolidOrGradient(value: unknown): value is SolidOrGradient {
  if (!validPaint(value)) return false;
  return validColor(value) || value.type === "linear" || value.type === "radial";
}

const point = (value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === 2 && isRatio((value as Record<string, unknown>).x) && isRatio((value as Record<string, unknown>).y);

export function validFill(value: unknown): value is Fill {
  return value === null || (Array.isArray(value) ? value.length > 0 && value.every(validPaint) : validPaint(value));
}

function validPaint(value: unknown): value is Paint {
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
  } else if (fill.type === "conic") {
    if (Object.keys(fill).sort().join() !== "angle,center,stops,type" || !point(fill.center) || !Number.isFinite(fill.angle)) return false;
  } else return false;
  if (!Array.isArray(fill.stops) || fill.stops.length < 2) return false;
  const stops = fill.stops as LinearFill["stops"];
  return stops.every((stop, index) => stop && typeof stop === "object" && !Array.isArray(stop) &&
    Object.keys(stop).sort().join() === "color,position" && isRatio(stop.position) && validColor(stop.color) &&
    (index === 0 || stops[index - 1].position <= stop.position));
}
