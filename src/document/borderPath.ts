import type { ColorResolver } from "@/document/shapePath.ts";
import { type BoxStyle, SIDES } from "@/document/types.ts";
import { normalizeRadii, type PathCommand, roundedRectPath, transformPath } from "@/document/shapePath.ts";

const QUARTER_TURN = Math.PI / 2;

export interface BorderPath { side: (typeof SIDES)[number]; color: string; commands: PathCommand[] }

interface Curve { cx: number; cy: number; rx: number; ry: number }
/** 辺の端の角。`split` は、隣の辺と分ける線が曲線と交わる角度（−180°〜−90°）。角丸のない曲線は null。 */
interface Corner { x: number; y: number; outer: Curve & { split: number } | null; inner: Curve & { split: number } | null }

/** 外側の角（原点）と内側の角 (x, y) を結ぶ線が、曲線と交わる角度。 */
function splitAngle({ cx, cy, rx, ry }: Curve, x: number, y: number): number {
  const a = (x / rx) ** 2 + (y / ry) ** 2;
  const b = x * cx / rx ** 2 + y * cy / ry ** 2;
  const c = (cx / rx) ** 2 + (cy / ry) ** 2 - 1;
  const distance = (b - Math.sqrt(Math.max(0, b * b - a * c))) / a;
  const angle = Math.atan2((distance * y - cy) / ry, (distance * x - cx) / rx);
  return Math.min(-QUARTER_TURN, angle > 0 ? angle - 2 * Math.PI : angle);
}

/** 上辺の左端に置いた角。`x` は隣の辺の太さ、`y` は自分の太さ。内側の半径は、外側の半径から太さを引く。`limit` は、内側の角丸が枠に収まる縮め方。 */
function corner(radius: number, x: number, y: number, limit: number): Corner {
  const outer = { cx: radius, cy: radius, rx: radius, ry: radius };
  const rx = (radius - x) * limit;
  const ry = (radius - y) * limit;
  const inner = { cx: x + rx, cy: y + ry, rx, ry };
  return { x, y, outer: radius > 0 ? { ...outer, split: splitAngle(outer, x, y) } : null, inner: rx > 0 && ry > 0 ? { ...inner, split: splitAngle(inner, x, y) } : null };
}

const arc = ({ cx, cy, rx, ry }: Curve, startAngle: number, endAngle: number): PathCommand => ({ kind: "arc", cx, cy, rx, ry, startAngle, endAngle, counterclockwise: endAngle < startAngle });
const at = ({ cx, cy, rx, ry }: Curve, angle: number) => ({ x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) });

/** 左上を原点に、長さ `length` の上辺として描いた形。 */
function sidePath(length: number, start: Corner, mirroredEnd: Corner): PathCommand[] {
  const flip = <T extends Curve & { split: number }>(curve: T | null) => curve && { ...curve, cx: length - curve.cx, split: -Math.PI - curve.split };
  const end = { x: length - mirroredEnd.x, y: mirroredEnd.y, outer: flip(mirroredEnd.outer), inner: flip(mirroredEnd.inner) };
  const top = -QUARTER_TURN;
  return [
    { kind: "move", ...(start.outer ? at(start.outer, start.outer.split) : { x: 0, y: 0 }) },
    ...(start.outer ? [arc(start.outer, start.outer.split, top)] : []),
    { kind: "line", ...(end.outer ? at(end.outer, top) : { x: length, y: 0 }) },
    ...(end.outer ? [arc(end.outer, top, end.outer.split)] : []),
    { kind: "line", ...(end.inner ? at(end.inner, end.inner.split) : { x: end.x, y: end.y }) },
    ...(end.inner ? [arc(end.inner, end.inner.split, top)] : []),
    { kind: "line", ...(start.inner ? at(start.inner, top) : { x: start.x, y: start.y }) },
    ...(start.inner ? [arc(start.inner, top, start.inner.split)] : []),
    { kind: "close" },
  ];
}

/** 太い線が反対側の角丸まで届くときに、線を切り抜く外側の形。届かなければ、縁をきれいに描くため切り抜かない。 */
export function borderClip(width: number, height: number, { border, cornerRadii }: Pick<BoxStyle, "border" | "cornerRadii">): PathCommand[] | null {
  const { topLeft, topRight, bottomRight, bottomLeft } = normalizeRadii(cornerRadii, width, height);
  const reaches = (side: BorderPath["side"], size: number, ...radii: number[]) => Math.max(...radii) > 0 && (border[side]?.width ?? 0) > size - Math.max(...radii);
  return reaches("top", height, bottomLeft, bottomRight) || reaches("right", width, topLeft, bottomLeft) || reaches("bottom", height, topLeft, topRight) || reaches("left", width, topRight, bottomRight)
    ? roundedRectPath(0, 0, width, height, cornerRadii) : null;
}

/** 辺ごとの線の形。角は CSS の border と同じく、外側の角と内側の角を結ぶ線で隣の辺と分ける。 */
export function borderPaths(width: number, height: number, { border, cornerRadii }: Pick<BoxStyle, "border" | "cornerRadii">, resolve: ColorResolver): BorderPath[] {
  const widthOf = (side: BorderPath["side"], size: number) => Math.min(border[side]?.width ?? 0, size);
  const [horizontal, vertical] = [widthOf("left", width) + widthOf("right", width), widthOf("top", height) + widthOf("bottom", height)];
  const horizontalScale = horizontal > width ? width / horizontal : 1;
  const verticalScale = vertical > height ? height / vertical : 1;
  const top = widthOf("top", height) * verticalScale;
  const bottom = widthOf("bottom", height) * verticalScale;
  const left = widthOf("left", width) * horizontalScale;
  const right = widthOf("right", width) * horizontalScale;
  const radii = normalizeRadii(cornerRadii, width, height);
  // 片側だけ太い線では内側の角丸どうしが重なりうるので、枠に収まるまで同じ割合で縮める。
  const inside = (radius: number, inset: number) => Math.max(0, radius - inset);
  const ratio = (size: number, sum: number) => sum > size ? size / sum : 1;
  const limit = Math.min(
    ratio(width - left - right, inside(radii.topLeft, left) + inside(radii.topRight, right)), ratio(width - left - right, inside(radii.bottomLeft, left) + inside(radii.bottomRight, right)),
    ratio(height - top - bottom, inside(radii.topLeft, top) + inside(radii.bottomLeft, bottom)), ratio(height - top - bottom, inside(radii.topRight, top) + inside(radii.bottomRight, bottom)));
  // 右・下・左の辺は、上辺として作った形を時計回りに回して置く。
  const sides = {
    top: { length: width, start: corner(radii.topLeft, left, top, limit), end: corner(radii.topRight, right, top, limit), place: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } },
    right: { length: height, start: corner(radii.topRight, top, right, limit), end: corner(radii.bottomRight, bottom, right, limit), place: { a: 0, b: 1, c: -1, d: 0, e: width, f: 0 } },
    bottom: { length: width, start: corner(radii.bottomRight, right, bottom, limit), end: corner(radii.bottomLeft, left, bottom, limit), place: { a: -1, b: 0, c: 0, d: -1, e: width, f: height } },
    left: { length: height, start: corner(radii.bottomLeft, bottom, left, limit), end: corner(radii.topLeft, top, left, limit), place: { a: 0, b: -1, c: 1, d: 0, e: 0, f: height } },
  };
  return SIDES.flatMap((side) => {
    const edge = border[side];
    if (!edge || edge.width === 0) return [];
    const { length, start, end, place } = sides[side];
    return [{ side, color: resolve(edge.color), commands: transformPath(sidePath(length, start, end), place) }];
  });
}
