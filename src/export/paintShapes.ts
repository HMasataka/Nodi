import { iconShape } from "@/document/iconLibrary.ts";
import type { PngRenderEnvironment } from "@/export/renderEnvironment.ts";
import { Result } from "@praha/byethrow";
import { STROKE_MITER_LIMIT } from "@/document/stroke.ts";
import { borderClip, borderPaths } from "@/document/borderPath.ts";
import type { BoxStyle, Color, IconNode } from "@/document/types.ts";
import { type PathCommand, type ResolvedConicFill, type ResolvedLinearFill, type ResolvedPatternFill, type ResolvedRadialFill, type ShapePaths, tracePath } from "@/document/shapePath.ts";

function paintPattern(ctx: CanvasRenderingContext2D, shape: ShapePaths, fill: ResolvedPatternFill) {
  const rule = shape.fillRule ?? "nonzero";
  tracePath(ctx, shape.fill);
  if (fill.background !== null) {
    ctx.fillStyle = fill.background;
    ctx.fill(rule);
  }
  ctx.save();
  ctx.clip(rule);
  tracePath(ctx, fill.lines);
  ctx.strokeStyle = fill.color;
  ctx.lineWidth = fill.width;
  if (fill.dash) {
    ctx.lineCap = "round";
    ctx.setLineDash(fill.dash);
  }
  ctx.stroke();
  ctx.restore();
}

/** グラデーションの塗り。`toLocal` は、描く先の座標がずれているか回っているときに、要素の左上から見た点を描く先の座標へ移す。 */
export function canvasGradient(ctx: CanvasRenderingContext2D, fill: ResolvedLinearFill | ResolvedRadialFill | ResolvedConicFill, width: number, height: number,
  toLocal: (point: { x: number; y: number }) => { x: number; y: number } = (point) => point): CanvasGradient {
  const at = ({ x, y }: { x: number; y: number }) => toLocal({ x: x * width, y: y * height });
  let gradient: CanvasGradient;
  if (fill.type === "linear") {
    const [start, end] = [at(fill.start), at(fill.end)];
    gradient = ctx.createLinearGradient(start.x, start.y, end.x, end.y);
  } else if (fill.type === "conic") {
    // Canvas は右を 0 とするので、上を 0 とする角度から直す。
    const center = at(fill.center);
    gradient = ctx.createConicGradient((fill.angle - 90) * Math.PI / 180, center.x, center.y);
  } else {
    const center = at(fill.center);
    gradient = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, fill.radius * Math.min(width, height));
  }
  fill.stops.forEach((stop) => gradient.addColorStop(stop.position, stop.color));
  return gradient;
}

function strokeShape(ctx: CanvasRenderingContext2D, shape: ShapePaths, path: PathCommand[], width: number, height: number) {
  tracePath(ctx, path);
  ctx.strokeStyle = typeof shape.strokeColor === "string" ? shape.strokeColor : canvasGradient(ctx, shape.strokeColor, width, height);
  ctx.lineWidth = shape.strokeWidth;
  // 編集画面の SVG と同じ形にする。角の比は Canvas の既定（10）ではなく SVG の既定（4）にそろえる。
  ctx.lineCap = shape.strokeCap;
  ctx.lineJoin = shape.strokeJoin;
  ctx.miterLimit = STROKE_MITER_LIMIT;
  if (shape.strokeDash) {
    // 破線は線ごとに設定し、次の線へ持ち越さないよう描いたらすぐ実線に戻す。
    ctx.setLineDash(shape.strokeDash);
    ctx.stroke();
    ctx.setLineDash([]);
  } else ctx.stroke();
}

/** 塗りの形の外側に出た線だけを描く。Canvas は外側で切り抜けないので、別のキャンバスで内側を消してから重ねる。 */
function strokeOutside(ctx: CanvasRenderingContext2D, shape: ShapePaths, path: PathCommand[], width: number, height: number, environment: PngRenderEnvironment): Result.Result<void, Error> {
  const layer = environment.createCanvas();
  layer.width = ctx.canvas.width;
  layer.height = ctx.canvas.height;
  const context = layer.getContext("2d");
  if (!context) return Result.fail(new Error("線の描画領域を作成できません"));
  context.setTransform(ctx.getTransform());
  strokeShape(context, shape, path, width, height);
  tracePath(context, shape.fill);
  context.globalCompositeOperation = "destination-out";
  context.fillStyle = "#000000";
  context.fill(shape.fillRule ?? "nonzero");
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
  return Result.succeed();
}

export function paintShape(ctx: CanvasRenderingContext2D, shape: ShapePaths, width: number, height: number, environment: PngRenderEnvironment): Result.Result<void, Error> {
  for (const color of shape.fillColors) {
    if (typeof color !== "string" && color.type === "pattern") { paintPattern(ctx, shape, color); continue; }
    tracePath(ctx, shape.fill);
    ctx.fillStyle = typeof color === "string" ? color : canvasGradient(ctx, color, width, height);
    ctx.fill(shape.fillRule ?? "nonzero");
  }
  if (!shape.stroke) return Result.succeed();
  if (shape.strokeSide === "outside") return strokeOutside(ctx, shape, shape.stroke, width, height, environment);
  if (shape.strokeSide === "inside") {
    ctx.save();
    tracePath(ctx, shape.fill);
    ctx.clip(shape.fillRule ?? "nonzero");
  }
  strokeShape(ctx, shape, shape.stroke, width, height);
  if (shape.strokeSide === "inside") ctx.restore();
  return Result.succeed();
}

export function paintBorder(ctx: CanvasRenderingContext2D, width: number, height: number, style: BoxStyle, resolve: (color: Color) => string) {
  const clip = borderClip(width, height, style);
  if (clip) {
    ctx.save();
    tracePath(ctx, clip);
    ctx.clip();
  }
  for (const edge of borderPaths(width, height, style, resolve)) {
    tracePath(ctx, edge.commands);
    ctx.fillStyle = edge.color;
    ctx.fill();
  }
  if (clip) ctx.restore();
}

// 編集画面の iconSvg と同じく、線の端と角を丸めて線を引き、塗る部分を重ねる。
export function paintIcon(ctx: CanvasRenderingContext2D, node: IconNode, resolve: (color: Color) => string) {
  const shape = iconShape(node);
  if (!shape) return;
  const color = resolve(node.style.color);
  tracePath(ctx, shape.stroke);
  ctx.strokeStyle = color;
  ctx.lineWidth = shape.strokeWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
  if (shape.fill.length === 0) return;
  tracePath(ctx, shape.fill);
  ctx.fillStyle = color;
  ctx.fill();
}
