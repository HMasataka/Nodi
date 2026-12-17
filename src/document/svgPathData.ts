import { Result } from "@praha/byethrow";

import type { VectorPathCommand } from "@/document/types.ts";
import { MAX_PATH_COMMANDS, vectorPathIssue } from "@/document/vectorPath.ts";

export interface SvgViewBox { x: number; y: number; width: number; height: number }
interface Point { x: number; y: number }
type PreviousControl = { kind: "cubic" | "quadratic"; point: Point } | null;
type PathToken = string | number;

/** 命令ごとの引数の数。同じ命令の引数が続くときは、この数ごとに区切って繰り返す。 */
const ARGUMENT_COUNTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
/** 円弧の引数のうち、大円弧と掃引の向きのフラグの位置。 */
const ARC_FLAG_POSITIONS = new Set([3, 4]);
const MAX_PATH_TOKENS = 15_000;
const fail = (message: string) => Result.fail(new Error(message));

function tokenizePathData(data: string): Result.Result<PathToken[], Error> {
  // lastIndexは一回の解析内だけで使用する。
  const numberPattern = /[+-]?(?:\d+\.\d+|\d+|\.\d+)(?:[eE][+-]?\d+)?/y;
  const tokens: PathToken[] = [];
  let offset = 0;
  let argumentCount = 0;
  let argumentIndex = 0;
  let arc = false;
  while (offset < data.length) {
    if (/[\s,]/.test(data[offset])) { offset++; continue; }
    if (/[a-zA-Z]/.test(data[offset])) {
      const count = ARGUMENT_COUNTS[data[offset].toUpperCase()];
      if (count === undefined) return fail(`未対応のSVGパス命令です: ${data[offset]}`);
      argumentCount = count;
      argumentIndex = 0;
      arc = data[offset].toUpperCase() === "A";
      tokens.push(data[offset++]);
      continue;
    }
    // フラグは1文字の0か1で、区切りなしで続けて書ける（"a1 1 0 00 1 1"）。数値として読むと"00"を1つにまとめてしまう。
    if (arc && ARC_FLAG_POSITIONS.has(argumentIndex % argumentCount)) {
      if (data[offset] !== "0" && data[offset] !== "1") return fail("SVGパスの円弧のフラグは0か1で指定してください");
      tokens.push(Number(data[offset++]));
      argumentIndex++;
      continue;
    }
    numberPattern.lastIndex = offset;
    const match = numberPattern.exec(data);
    if (!match) return fail(`SVGパスの座標が不正です: ${data.slice(offset, offset + 12)}`);
    const value = Number(match[0]);
    if (!Number.isFinite(value)) return fail("SVGパスの座標は有限値で指定してください");
    tokens.push(value);
    offset = numberPattern.lastIndex;
    argumentIndex++;
    if (tokens.length > MAX_PATH_TOKENS) return fail("SVGパスの命令が多すぎます");
  }
  return Result.succeed(tokens);
}

function reflectedControl(previous: PreviousControl, kind: "cubic" | "quadratic", current: Point): Point {
  if (previous?.kind !== kind) return current;
  return { x: current.x * 2 - previous.point.x, y: current.y * 2 - previous.point.y };
}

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
function arcToCubics(start: Point, radii: Point, rotationDegrees: number, largeArc: boolean, sweep: boolean, end: Point): Point[][] {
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

/** 対応済みのSVG命令を、viewBox基準の直線・3次ベジェへ変換する。失敗時は部分結果を返さない。 */
export function parseSvgPathData(data: string, box: SvgViewBox): Result.Result<VectorPathCommand[], Error> {
  const tokenized = tokenizePathData(data);
  if (Result.isFailure(tokenized)) return tokenized;
  const tokens = tokenized.value;
  const commands: VectorPathCommand[] = [];
  let index = 0;
  let activeCommand = "";
  let current: Point = { x: 0, y: 0 };
  let subpathStart = current;
  let previousControl: PreviousControl = null;

  // 引数が不足した場合はカーソルを進めない。呼び出し側が命令ごとのエラーを返す。
  const take = (count: number): number[] | null => {
    const values = tokens.slice(index, index + count);
    if (values.length !== count || values.some((value) => typeof value !== "number")) return null;
    index += count;
    return values as number[];
  };
  const normalize = (point: Point): Point => ({ x: (point.x - box.x) / box.width, y: (point.y - box.y) / box.height });
  const appendCubic = (first: Point, second: Point, end: Point) => {
    const control1 = normalize(first);
    const control2 = normalize(second);
    commands.push({ kind: "cubic", x1: control1.x, y1: control1.y, x2: control2.x, y2: control2.y, ...normalize(end) });
  };

  while (index < tokens.length) {
    if (typeof tokens[index] === "string") activeCommand = tokens[index++] as string;
    if (!activeCommand) return fail("SVGパスはM命令から始めてください");
    const kind = activeCommand.toUpperCase();
    const relative = activeCommand !== kind;
    // 同じ命令内の全制御点と終点は、命令開始時のcurrentを基準にする。
    const resolve = (x: number, y: number): Point => ({ x: x + (relative ? current.x : 0), y: y + (relative ? current.y : 0) });
    if (kind === "Z") {
      commands.push({ kind: "close" });
      current = subpathStart;
      previousControl = null;
      activeCommand = "";
      continue;
    }
    if (typeof tokens[index] !== "number") return fail(`SVGパスの${kind}命令に座標がありません`);
    let end: Point;
    let nextControl: PreviousControl = null;
    switch (kind) {
      case "M":
      case "L": {
        const values = take(2);
        if (!values) return fail("SVGパスの座標が不足しています");
        const [x, y] = values;
        end = resolve(x, y);
        commands.push({ kind: kind === "M" ? "move" : "line", ...normalize(end) });
        if (kind === "M") {
          subpathStart = end;
          // movetoに続く座標の省略記法はlinetoになる。
          activeCommand = relative ? "l" : "L";
        }
        break;
      }
      case "H":
      case "V": {
        const values = take(1);
        if (!values) return fail("SVGパスの座標が不足しています");
        const [value] = values;
        end = kind === "H" ? { x: value + (relative ? current.x : 0), y: current.y }
          : { x: current.x, y: value + (relative ? current.y : 0) };
        commands.push({ kind: "line", ...normalize(end) });
        break;
      }
      case "C": {
        const values = take(6);
        if (!values) return fail("SVGパスの曲線座標が不足しています");
        const [x1, y1, x2, y2, x, y] = values;
        const second = resolve(x2, y2);
        end = resolve(x, y);
        appendCubic(resolve(x1, y1), second, end);
        nextControl = { kind: "cubic", point: second };
        break;
      }
      case "S": {
        const values = take(4);
        if (!values) return fail("SVGパスの曲線座標が不足しています");
        const [x2, y2, x, y] = values;
        const second = resolve(x2, y2);
        end = resolve(x, y);
        appendCubic(reflectedControl(previousControl, "cubic", current), second, end);
        nextControl = { kind: "cubic", point: second };
        break;
      }
      case "Q":
      case "T": {
        const values = take(kind === "Q" ? 4 : 2);
        if (!values) return fail("SVGパスの曲線座標が不足しています");
        let control: Point;
        if (kind === "Q") {
          const [cx, cy, x, y] = values;
          control = resolve(cx, cy);
          end = resolve(x, y);
        } else {
          const [x, y] = values;
          control = reflectedControl(previousControl, "quadratic", current);
          end = resolve(x, y);
        }
        // 2次ベジェの制御点へ両端から2/3進むと、同じ曲線の3次制御点になる。
        const first = { x: current.x + (control.x - current.x) * 2 / 3, y: current.y + (control.y - current.y) * 2 / 3 };
        const second = { x: end.x + (control.x - end.x) * 2 / 3, y: end.y + (control.y - end.y) * 2 / 3 };
        appendCubic(first, second, end);
        nextControl = { kind: "quadratic", point: control };
        break;
      }
      case "A": {
        const values = take(7);
        if (!values) return fail("SVGパスの円弧の引数が不足しています");
        const [rx, ry, rotation, largeArc, sweep, x, y] = values;
        end = resolve(x, y);
        if (end.x === current.x && end.y === current.y) break;
        if (rx === 0 || ry === 0) {
          commands.push({ kind: "line", ...normalize(end) });
          break;
        }
        for (const [first, second, point] of arcToCubics(current, { x: rx, y: ry }, rotation, largeArc === 1, sweep === 1, end)) appendCubic(first, second, point);
        break;
      }
      default: return fail(`未対応のSVGパス命令です: ${activeCommand}`);
    }
    current = end;
    // 曲線以外の命令はnullへ戻す。別種の曲線の制御点を引き継がない。
    previousControl = nextControl;
    if (commands.length > MAX_PATH_COMMANDS) return fail("SVGパスの命令が多すぎます");
  }
  const issue = vectorPathIssue(commands, "nonzero");
  return issue ? fail(issue) : Result.succeed(commands);
}
