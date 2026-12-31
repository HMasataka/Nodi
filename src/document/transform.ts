import type { Geometry } from "@/document/types.ts";

export interface Point { x: number; y: number }
export interface Transform { a: number; b: number; c: number; d: number; e: number; f: number }

export const IDENTITY_TRANSFORM: Transform = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

export function normalizeRotation(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

function rotationComponents(degrees: number) {
  const radians = degrees * Math.PI / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  return { cosine: Math.abs(cosine) < 1e-15 ? 0 : cosine, sine: Math.abs(sine) < 1e-15 ? 0 : sine };
}

export function rotatePoint(point: Point, degrees: number, center: Point = { x: 0, y: 0 }): Point {
  const { cosine, sine } = rotationComponents(degrees);
  const x = point.x - center.x;
  const y = point.y - center.y;
  return { x: center.x + x * cosine - y * sine, y: center.y + x * sine + y * cosine };
}

export function composeTransform(parent: Transform, child: Transform): Transform {
  return {
    a: parent.a * child.a + parent.c * child.b,
    b: parent.b * child.a + parent.d * child.b,
    c: parent.a * child.c + parent.c * child.d,
    d: parent.b * child.c + parent.d * child.d,
    e: parent.a * child.e + parent.c * child.f + parent.e,
    f: parent.b * child.e + parent.d * child.f + parent.f,
  };
}

/** 要素の向き。中心を軸に、反転・縦の傾斜・横の傾斜・回転の順で掛ける。 */
export interface Orientation { rotation: number; skewX?: number; skewY?: number; flipX?: boolean; flipY?: boolean }

export const SKEW_LIMIT = 90;
export const isSkewAngle = (value: unknown): value is number => typeof value === "number" && Math.abs(value) < SKEW_LIMIT;
export const isSkewed = ({ skewX, skewY }: Orientation): boolean => Boolean(skewX) || Boolean(skewY);

/**
 * 向きだけの変換。線形部分は R(rotation)·Kx(skewX)·Ky(skewY)·diag(flipX ? -1 : 1, flipY ? -1 : 1)。
 * 傾斜を1つずつ掛けるので、どの角度でも面積が変わらず、要素が線に潰れない（CSS の skew(x, y) のように同時に掛けると潰れる）。
 */
export function orientationTransform(node: Orientation): Transform {
  const { cosine, sine } = rotationComponents(node.rotation);
  const horizontal = Math.tan((node.skewX ?? 0) * Math.PI / 180);
  const vertical = Math.tan((node.skewY ?? 0) * Math.PI / 180);
  const scaleX = node.flipX ? -1 : 1;
  const scaleY = node.flipY ? -1 : 1;
  return {
    a: (cosine * (1 + horizontal * vertical) - sine * vertical) * scaleX,
    b: (sine * (1 + horizontal * vertical) + cosine * vertical) * scaleX,
    c: (cosine * horizontal - sine) * scaleY,
    d: (sine * horizontal + cosine) * scaleY,
    e: 0, f: 0,
  };
}

/** 要素の中心から見た点を、要素の向きに合わせた位置に移す。 */
export function orientPoint(point: Point, orientation: Orientation): Point {
  return transformVector(orientationTransform(orientation), point);
}

export function nodeTransform(node: Geometry & Orientation): Transform {
  const { a, b, c, d } = orientationTransform(node);
  const centerX = node.width / 2;
  const centerY = node.height / 2;
  return { a, b, c, d, e: node.x + centerX - a * centerX - c * centerY, f: node.y + centerY - b * centerX - d * centerY };
}

/**
 * 変換の線形部分を、回転・傾斜・反転に分ける（orientationTransform の逆）。上下の反転は `current` のまま保ち、裏返るかどうかから左右の反転を決める。
 * 同じ見た目を表す組が2つあれば、`current` の傾斜に近いほうを返す。傾斜の内側で回転や傾斜をした変換には表せないものもあり、そのときは近い形にする。
 */
export function orientationFrom(transform: Transform, current: Orientation): { rotation: number; skewX: number; skewY: number; flipX: boolean } {
  const determinant = transform.a * transform.d - transform.b * transform.c;
  const flipX = determinant < 0 !== Boolean(current.flipY);
  const size = Math.sqrt(Math.abs(determinant));
  const scaleX = (flipX ? -1 : 1) / size;
  const scaleY = (current.flipY ? -1 : 1) / size;
  const [a, b, c, d] = [transform.a * scaleX, transform.b * scaleX, transform.c * scaleY, transform.d * scaleY];
  // 2列目は R·(tan skewX, 1) なので、その長さから横の傾斜が、向きから回転が決まる。
  const squared = c * c + d * d - 1;
  const horizontal = squared > 1e-12 ? Math.sqrt(squared) : 0;
  const degrees = (radians: number) => radians * 180 / Math.PI;
  const [first, second] = [horizontal, -horizontal].map((tangent) => {
    const angle = Math.atan2(d, c) - Math.atan2(1, tangent);
    return { rotation: normalizeRotation(degrees(angle)), skewX: degrees(Math.atan(tangent)), skewY: degrees(Math.atan(b * Math.cos(angle) - a * Math.sin(angle))), flipX };
  });
  const distance = ({ skewX, skewY }: { skewX: number; skewY: number }) => Math.abs(skewX - (current.skewX ?? 0)) + Math.abs(skewY - (current.skewY ?? 0));
  return distance(second) < distance(first) ? second : first;
}

/** 傾斜していない向きの属性を持たない形にそろえる。 */
export function skewAttributes(skewX: number, skewY: number): { skewX?: number; skewY?: number } {
  return { ...(skewX === 0 ? {} : { skewX }), ...(skewY === 0 ? {} : { skewY }) };
}

export function transformPoint(transform: Transform, point: Point): Point {
  return { x: transform.a * point.x + transform.c * point.y + transform.e, y: transform.b * point.x + transform.d * point.y + transform.f };
}

export function transformVector(transform: Transform, vector: Point): Point {
  return { x: transform.a * vector.x + transform.c * vector.y, y: transform.b * vector.x + transform.d * vector.y };
}

export function invertTransform(transform: Transform): Transform {
  const determinant = transform.a * transform.d - transform.b * transform.c;
  const a = transform.d / determinant;
  const b = -transform.b / determinant;
  const c = -transform.c / determinant;
  const d = transform.a / determinant;
  return { a, b, c, d, e: -a * transform.e - c * transform.f, f: -b * transform.e - d * transform.f };
}

export function transformedCorners(transform: Transform, width: number, height: number): [Point, Point, Point, Point] {
  return [
    transformPoint(transform, { x: 0, y: 0 }),
    transformPoint(transform, { x: width, y: 0 }),
    transformPoint(transform, { x: width, y: height }),
    transformPoint(transform, { x: 0, y: height }),
  ];
}

export function cornersAabb(corners: readonly Point[]) {
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  return { x: left, y: top, width: right - left, height: bottom - top, left, top, right, bottom,
    centerX: (left + right) / 2, centerY: (top + bottom) / 2 };
}
