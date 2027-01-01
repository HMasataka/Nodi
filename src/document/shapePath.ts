import { fillPaints } from "@/document/fill.ts";
import { isClosedPath } from "@/document/vectorPath.ts";
import { type BoxStyle, type Color, type CornerRadii, type Fill, type Paint, type PathFillRule, type PathNode, type PatternFill, type ShapeStyle, type SolidOrGradient, type Stroke, type StrokeCap, type StrokeJoin, type VectorPathCommand } from "@/document/types.ts";
import { DEFAULT_STROKE_CAP, DEFAULT_STROKE_JOIN } from "@/document/stroke.ts";
import { type Transform, transformPoint } from "@/document/transform.ts";

export type PathCommand =
  | { kind: "move"; x: number; y: number }
  | { kind: "line"; x: number; y: number }
  | { kind: "cubic"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { kind: "arc"; cx: number; cy: number; rx: number; ry: number; startAngle: number; endAngle: number; counterclockwise: boolean; rotation?: number }
  | { kind: "close" };

const HALF_TURN = Math.PI;
const QUARTER_TURN = Math.PI / 2;
const FULL_TURN = Math.PI * 2;

export function normalizeRadii(radii: CornerRadii, width: number, height: number): CornerRadii {
  const { topLeft, topRight, bottomRight, bottomLeft } = radii;
  const ratio = (size: number, sum: number) => sum > 0 ? size / sum : 1;
  const factor = Math.min(1, ratio(width, topLeft + topRight), ratio(width, bottomLeft + bottomRight),
    ratio(height, topLeft + bottomLeft), ratio(height, topRight + bottomRight));
  return { topLeft: topLeft * factor, topRight: topRight * factor, bottomRight: bottomRight * factor, bottomLeft: bottomLeft * factor };
}

export function roundedRectPath(x: number, y: number, width: number, height: number, radii: CornerRadii): PathCommand[] {
  const { topLeft, topRight, bottomRight, bottomLeft } = normalizeRadii(radii, width, height);
  const right = x + width;
  const bottom = y + height;
  const commands: PathCommand[] = [
    { kind: "move", x: x + topLeft, y },
    { kind: "line", x: right - topRight, y },
  ];
  if (topRight > 0) commands.push({ kind: "arc", cx: right - topRight, cy: y + topRight, rx: topRight, ry: topRight, startAngle: -QUARTER_TURN, endAngle: 0, counterclockwise: false });
  commands.push({ kind: "line", x: right, y: bottom - bottomRight });
  if (bottomRight > 0) commands.push({ kind: "arc", cx: right - bottomRight, cy: bottom - bottomRight, rx: bottomRight, ry: bottomRight, startAngle: 0, endAngle: QUARTER_TURN, counterclockwise: false });
  commands.push({ kind: "line", x: x + bottomLeft, y: bottom });
  if (bottomLeft > 0) commands.push({ kind: "arc", cx: x + bottomLeft, cy: bottom - bottomLeft, rx: bottomLeft, ry: bottomLeft, startAngle: QUARTER_TURN, endAngle: HALF_TURN, counterclockwise: false });
  commands.push({ kind: "line", x, y: y + topLeft });
  if (topLeft > 0) commands.push({ kind: "arc", cx: x + topLeft, cy: y + topLeft, rx: topLeft, ry: topLeft, startAngle: HALF_TURN, endAngle: HALF_TURN + QUARTER_TURN, counterclockwise: false });
  commands.push({ kind: "close" });
  return commands;
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): PathCommand[] {
  return [
    { kind: "move", x: cx + rx, y: cy },
    { kind: "arc", cx, cy, rx, ry, startAngle: 0, endAngle: HALF_TURN, counterclockwise: false },
    { kind: "arc", cx, cy, rx, ry, startAngle: HALF_TURN, endAngle: FULL_TURN, counterclockwise: false },
    { kind: "close" },
  ];
}

/** 円弧を曲線に直す。円弧は中心と角度で持つので、裏返したり傾けたりする変換を掛けられない。 */
function arcCurves({ cx, cy, rx, ry, startAngle, endAngle, counterclockwise, rotation = 0 }: Extract<PathCommand, { kind: "arc" }>): PathCommand[] {
  const turn = (((endAngle - startAngle) * (counterclockwise ? -1 : 1)) % FULL_TURN + FULL_TURN) % FULL_TURN || (startAngle === endAngle ? 0 : FULL_TURN);
  const count = Math.ceil(turn / QUARTER_TURN);
  const step = (counterclockwise ? -turn : turn) / count;
  const reach = 4 / 3 * Math.tan(step / 4);
  const at = (x: number, y: number) => ({ x: cx + rx * x * Math.cos(rotation) - ry * y * Math.sin(rotation), y: cy + rx * x * Math.sin(rotation) + ry * y * Math.cos(rotation) });
  return Array.from({ length: count }, (_, index) => {
    const [from, to] = [startAngle + step * index, startAngle + step * (index + 1)];
    const first = at(Math.cos(from) - reach * Math.sin(from), Math.sin(from) + reach * Math.cos(from));
    const second = at(Math.cos(to) + reach * Math.sin(to), Math.sin(to) - reach * Math.cos(to));
    return { kind: "cubic", x1: first.x, y1: first.y, x2: second.x, y2: second.y, ...at(Math.cos(to), Math.sin(to)) };
  });
}

export function transformPath(commands: PathCommand[], transform: Transform): PathCommand[] {
  const angle = Math.atan2(transform.b, transform.a);
  const onlyRotates = Math.abs(transform.a - transform.d) < 1e-9 && Math.abs(transform.b + transform.c) < 1e-9;
  return (onlyRotates ? commands : commands.flatMap((command) => command.kind === "arc" ? arcCurves(command) : [command])).map((command) => {
    if (command.kind === "close") return command;
    if (command.kind === "arc") {
      const center = transformPoint(transform, { x: command.cx, y: command.cy });
      return { ...command, cx: center.x, cy: center.y, rotation: (command.rotation ?? 0) + angle };
    }
    if (command.kind === "cubic") {
      const first = transformPoint(transform, { x: command.x1, y: command.y1 });
      const second = transformPoint(transform, { x: command.x2, y: command.y2 });
      return { ...command, ...transformPoint(transform, command), x1: first.x, y1: first.y, x2: second.x, y2: second.y };
    }
    return { ...command, ...transformPoint(transform, command) };
  });
}

/** 外へ広げるとき（負の `inset`）も、丸めていない角は尖ったままにする。 */
function insetRadius(radius: number, inset: number): number {
  return radius === 0 ? 0 : Math.max(0, radius - inset);
}

function insetRadii(radii: CornerRadii, inset: number): CornerRadii {
  return {
    topLeft: insetRadius(radii.topLeft, inset),
    topRight: insetRadius(radii.topRight, inset),
    bottomRight: insetRadius(radii.bottomRight, inset),
    bottomLeft: insetRadius(radii.bottomLeft, inset),
  };
}

interface ResolvedFillStop { position: number; color: string }
export interface ResolvedLinearFill { type: "linear"; start: { x: number; y: number }; end: { x: number; y: number }; stops: ResolvedFillStop[] }
export interface ResolvedConicFill { type: "conic"; center: { x: number; y: number }; angle: number; stops: ResolvedFillStop[] }
export interface ResolvedRadialFill { type: "radial"; center: { x: number; y: number }; radius: number; stops: ResolvedFillStop[] }
/** 模様は、どの種類も同じ太さの線として描く。水玉は、長さ 0 の線と隙間を繰り返す、端の丸い線にする。 */
export interface ResolvedPatternFill { type: "pattern"; background: string | null; color: string; lines: PathCommand[]; width: number; dash: number[] | null }
export type ResolvedFill = string | ResolvedLinearFill | ResolvedRadialFill | ResolvedConicFill | ResolvedPatternFill;

export type ColorResolver = (color: Color) => string;

/** 要素の枠を覆う模様の線。左上を起点に並べるので、大きさを変えても線の位置は動かない。 @internal */
export function patternLines({ pattern, spacing, size, angle }: PatternFill, width: number, height: number): PathCommand[] {
  const family = (degrees: number): PathCommand[] => {
    const radians = degrees * Math.PI / 180;
    const along = { x: Math.cos(radians), y: Math.sin(radians) };
    const corners = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: 0, y: height }, { x: width, y: height }];
    const lengths = corners.map(({ x, y }) => x * along.x + y * along.y);
    const depths = corners.map(({ x, y }) => y * along.x - x * along.y);
    // 点は升目の中央に置き、線は起点から始める。
    const offset = pattern === "dots" ? spacing / 2 : 0;
    const from = (Math.floor(Math.min(...lengths) / spacing) - 1) * spacing + offset;
    const to = Math.max(...lengths) + spacing;
    const first = Math.ceil((Math.min(...depths) - offset - size) / spacing);
    const last = Math.floor((Math.max(...depths) - offset + size) / spacing);
    return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => {
      const depth = (first + index) * spacing + offset;
      const at = (length: number) => ({ x: length * along.x - depth * along.y, y: length * along.y + depth * along.x });
      return [{ kind: "move" as const, ...at(from) }, { kind: "line" as const, ...at(to) }];
    }).flat();
  };
  return pattern === "grid" ? [...family(angle), ...family(angle + 90)] : family(angle);
}

export function resolveFill(fill: SolidOrGradient, resolve: ColorResolver, width: number, height: number): string | ResolvedLinearFill | ResolvedRadialFill;
export function resolveFill(fill: Paint, resolve: ColorResolver, width: number, height: number): ResolvedFill;
export function resolveFill(fill: Paint, resolve: ColorResolver, width: number, height: number): ResolvedFill {
  if (typeof fill === "string" || fill.type === "palette") return resolve(fill);
  if (fill.type === "linear") {
    return { type: "linear", start: fill.start, end: fill.end, stops: fill.stops.map((stop) => ({ position: stop.position, color: resolve(stop.color) })) };
  }
  if (fill.type === "pattern") {
    return { type: "pattern", background: fill.background === null ? null : resolve(fill.background), color: resolve(fill.color),
      lines: patternLines(fill, width, height), width: fill.size, dash: fill.pattern === "dots" ? [0, fill.spacing] : null };
  }
  const stops = fill.stops.map((stop) => ({ position: stop.position, color: resolve(stop.color) }));
  return fill.type === "conic" ? { type: "conic", center: fill.center, angle: fill.angle, stops } : { type: "radial", center: fill.center, radius: fill.radius, stops };
}

/** 塗りを、描く順（下に描くものから）に解決する。 */
function resolveFills(fill: Fill, resolve: ColorResolver, width: number, height: number): ResolvedFill[] {
  return fillPaints(fill).map((paint) => resolveFill(paint, resolve, width, height)).reverse();
}

export interface ShapePaths {
  fill: PathCommand[];
  /** 塗りの色。下に描くものから並ぶ。 */
  fillColors: ResolvedFill[];
  stroke: PathCommand[] | null;
  strokeColor: string | ResolvedLinearFill | ResolvedRadialFill;
  strokeWidth: number;
  /** 線の端と角。矩形・楕円・フレームの閉じた内側線は既定（平らな端と尖った角）で描く。 */
  strokeCap: StrokeCap;
  strokeJoin: StrokeJoin;
  /** 線と隙間の長さ（px）。null なら実線。編集画面と PNG で同じ並びを使い、破線は線の始点から数える。 */
  strokeDash: number[] | null;
  /** 2倍の太さの線から、塗りの形の内側か外側だけを残す。パスはずらした形を作れないので、これで線の位置を変える。 */
  strokeSide?: "inside" | "outside";
  fillRule?: PathFillRule;
}

/** 0〜1 の座標で持つパスの命令を、要素の大きさに合わせる。 */
function scaleCommand(command: VectorPathCommand, width: number, height: number): PathCommand {
  if (command.kind === "close") return command;
  const end = { x: command.x * width, y: command.y * height };
  if (command.kind !== "cubic") return { kind: command.kind, ...end };
  return { kind: "cubic", ...end, x1: command.x1 * width, y1: command.y1 * height, x2: command.x2 * width, y2: command.y2 * height };
}

/** 要素の大きさに合わせた、パスの命令。 */
export function scaledCommands(node: PathNode): PathCommand[] {
  return node.commands.map((command) => scaleCommand(command, node.width, node.height));
}

/** 命令の点（曲線のハンドルも含む）を囲む範囲。円弧は含まない。 */
export function commandBounds(commands: readonly PathCommand[]): { left: number; top: number; right: number; bottom: number } {
  const points = commands.flatMap((command) => {
    if (command.kind === "cubic") return [command, { x: command.x1, y: command.y1 }, { x: command.x2, y: command.y2 }];
    return command.kind === "move" || command.kind === "line" ? [command] : [];
  });
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

export function vectorShape(node: PathNode, resolve: ColorResolver): ShapePaths {
  const commands = scaledCommands(node);
  const align = isClosedPath(node.commands) ? node.style.stroke?.align ?? "center" : "center";
  return { fill: commands, fillColors: resolveFills(node.style.fill, resolve, node.width, node.height), stroke: node.style.stroke?.width ? commands : null,
    strokeColor: resolveFill(node.style.stroke?.color ?? "#000000", resolve, node.width, node.height), strokeWidth: (node.style.stroke?.width ?? 0) * (align === "center" ? 1 : 2), ...(align === "center" ? {} : { strokeSide: align }), strokeDash: node.style.stroke?.dash ?? null,
    strokeCap: node.style.stroke?.cap ?? DEFAULT_STROKE_CAP, strokeJoin: node.style.stroke?.join ?? DEFAULT_STROKE_JOIN, fillRule: node.fillRule };
}

/** 矩形・楕円・フレームの線の太さと、線の中心を枠から内側へずらす量。枠より太い線は、内側に描くときだけ枠に収める。 */
function strokePlacement(stroke: Stroke | null, width: number, height: number): { strokeWidth: number; inset: number } {
  const strokeWidth = stroke?.width ?? 0;
  if (stroke?.align === "center") return { strokeWidth, inset: 0 };
  if (stroke?.align === "outside") return { strokeWidth, inset: -strokeWidth / 2 };
  const fitted = Math.min(strokeWidth, width, height);
  return { strokeWidth: fitted, inset: fitted / 2 };
}

export function boxShape(width: number, height: number, style: BoxStyle, resolve: ColorResolver): ShapePaths {
  const { strokeWidth, inset } = strokePlacement(style.stroke, width, height);
  return {
    fill: roundedRectPath(0, 0, width, height, style.cornerRadii),
    fillColors: resolveFills(style.fill, resolve, width, height),
    stroke: style.stroke && strokeWidth > 0
      ? roundedRectPath(inset, inset, width - inset * 2, height - inset * 2, insetRadii(inset < 0 ? normalizeRadii(style.cornerRadii, width, height) : style.cornerRadii, inset))
      : null,
    strokeColor: resolveFill(style.stroke?.color ?? "#000000", resolve, width, height),
    strokeWidth,
    strokeCap: DEFAULT_STROKE_CAP,
    strokeJoin: DEFAULT_STROKE_JOIN,
    strokeDash: style.stroke?.dash ?? null,
  };
}

export function ellipseShape(width: number, height: number, style: ShapeStyle, resolve: ColorResolver): ShapePaths {
  const { strokeWidth, inset } = strokePlacement(style.stroke, width, height);
  const cx = width / 2;
  const cy = height / 2;
  return {
    fill: ellipsePath(cx, cy, cx, cy),
    fillColors: resolveFills(style.fill, resolve, width, height),
    stroke: style.stroke && strokeWidth > 0
      ? ellipsePath(cx, cy, Math.max(0, cx - inset), Math.max(0, cy - inset))
      : null,
    strokeColor: resolveFill(style.stroke?.color ?? "#000000", resolve, width, height),
    strokeWidth,
    strokeCap: DEFAULT_STROKE_CAP,
    strokeJoin: DEFAULT_STROKE_JOIN,
    strokeDash: style.stroke?.dash ?? null,
  };
}

function format(value: number): string {
  return String(Number(value.toFixed(3)));
}

export function pathToString(commands: PathCommand[]): string {
  return commands.map((command): string => {
    switch (command.kind) {
      case "move": return `M ${format(command.x)} ${format(command.y)}`;
      case "line": return `L ${format(command.x)} ${format(command.y)}`;
      case "cubic": return `C ${format(command.x1)} ${format(command.y1)} ${format(command.x2)} ${format(command.y2)} ${format(command.x)} ${format(command.y)}`;
      case "arc": {
        const rotation = command.rotation ?? 0;
        const x = command.rx * Math.cos(command.endAngle);
        const y = command.ry * Math.sin(command.endAngle);
        const endX = command.cx + x * Math.cos(rotation) - y * Math.sin(rotation);
        const endY = command.cy + x * Math.sin(rotation) + y * Math.cos(rotation);
        const largeArc = Math.abs(command.endAngle - command.startAngle) > HALF_TURN ? 1 : 0;
        const sweep = command.counterclockwise ? 0 : 1;
        return `A ${format(command.rx)} ${format(command.ry)} ${format(rotation * 180 / Math.PI)} ${largeArc} ${sweep} ${format(endX)} ${format(endY)}`;
      }
      case "close": return "Z";
    }
  }).join(" ");
}

export function tracePath(ctx: CanvasRenderingContext2D, commands: PathCommand[]): void {
  ctx.beginPath();
  for (const command of commands) {
    switch (command.kind) {
      case "move": ctx.moveTo(command.x, command.y); break;
      case "line": ctx.lineTo(command.x, command.y); break;
      case "cubic": ctx.bezierCurveTo(command.x1, command.y1, command.x2, command.y2, command.x, command.y); break;
      case "arc": ctx.ellipse(command.cx, command.cy, command.rx, command.ry, command.rotation ?? 0, command.startAngle, command.endAngle, command.counterclockwise); break;
      case "close": ctx.closePath(); break;
      default: command satisfies never;
    }
  }
}
