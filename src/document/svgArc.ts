export interface Point { x: number; y: number }

/** 円弧の1区間（90°以下）を3次ベジェで近似するときの、接線方向の制御点の長さ（単位円）。 */
function arcHandleLength(sweep: number) {
  return 4 / 3 * Math.tan(sweep / 4);
}

function vectorAngle(ux: number, uy: number, vx: number, vy: number) {
  return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
}

/**
 * 端点で表した円弧を、90°以下ごとの3次ベジェの [制御点1, 制御点2, 終点] に分ける。
 * W3C SVG 2 の実装ノート（端点表記から中心表記への変換、範囲外の半径の補正）に従う。
 * 終点が始点と同じ円弧は空、半径が0の円弧は直線として呼び出し側で扱う。
 */
export function arcToCubics(start: Point, radii: Point, rotationDegrees: number, largeArc: boolean, sweep: boolean, end: Point): Point[][] {
  const phi = rotationDegrees * Math.PI / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const halfX = (start.x - end.x) / 2;
  const halfY = (start.y - end.y) / 2;
  const x1 = cos * halfX + sin * halfY;
  const y1 = -sin * halfX + cos * halfY;
  let rx = Math.abs(radii.x);
  let ry = Math.abs(radii.y);
  const lambda = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  // 半径を補正した直後は理論上0になるが、丸め誤差で負になることがある。
  const factor = (largeArc !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, numerator / denominator));
  const centerX1 = factor * rx * y1 / ry;
  const centerY1 = -factor * ry * x1 / rx;
  const centerX = cos * centerX1 - sin * centerY1 + (start.x + end.x) / 2;
  const centerY = sin * centerX1 + cos * centerY1 + (start.y + end.y) / 2;
  const ux = (x1 - centerX1) / rx;
  const uy = (y1 - centerY1) / ry;
  const startAngle = vectorAngle(1, 0, ux, uy);
  let delta = vectorAngle(ux, uy, (-x1 - centerX1) / rx, (-y1 - centerY1) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;

  const pointAt = (unitX: number, unitY: number): Point => ({
    x: centerX + rx * cos * unitX - ry * sin * unitY,
    y: centerY + rx * sin * unitX + ry * cos * unitY,
  });
  // 浮動小数の誤差で90°をわずかに超えた区間を5つ目に分けない。
  const count = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9));
  const step = delta / count;
  const handle = arcHandleLength(step);
  const segments: Point[][] = [];
  for (let segment = 0; segment < count; segment++) {
    const from = startAngle + step * segment;
    const to = from + step;
    const first = pointAt(Math.cos(from) - handle * Math.sin(from), Math.sin(from) + handle * Math.cos(from));
    const second = pointAt(Math.cos(to) + handle * Math.sin(to), Math.sin(to) - handle * Math.cos(to));
    // 最後の区間の終点は計算値ではなく指定された終点にそろえ、誤差を次の命令へ持ち越さない。
    segments.push([first, second, segment === count - 1 ? end : pointAt(Math.cos(to), Math.sin(to))]);
  }
  return segments;
}
