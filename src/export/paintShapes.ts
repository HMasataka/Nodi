import { iconShape } from "@/document/iconLibrary.ts";
import { STROKE_MITER_LIMIT } from "@/document/stroke.ts";
import type { Border, Color, IconNode } from "@/document/types.ts";
import { borderPaths, type ResolvedPatternFill, type ShapePaths, tracePath } from "@/document/shapePath.ts";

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

export function paintShape(ctx: CanvasRenderingContext2D, shape: ShapePaths, width: number, height: number) {
  if (shape.fillColor !== null && typeof shape.fillColor !== "string" && shape.fillColor.type === "pattern") paintPattern(ctx, shape, shape.fillColor);
  else if (shape.fillColor !== null) {
    tracePath(ctx, shape.fill);
    if (typeof shape.fillColor === "string") ctx.fillStyle = shape.fillColor;
    else {
      const fill = shape.fillColor;
      const gradient = fill.type === "linear"
        ? ctx.createLinearGradient(fill.start.x * width, fill.start.y * height, fill.end.x * width, fill.end.y * height)
        : ctx.createRadialGradient(fill.center.x * width, fill.center.y * height, 0,
          fill.center.x * width, fill.center.y * height, fill.radius * Math.min(width, height));
      fill.stops.forEach((stop) => gradient.addColorStop(stop.position, stop.color));
      ctx.fillStyle = gradient;
    }
    ctx.fill(shape.fillRule ?? "nonzero");
  }
  if (shape.stroke) {
    tracePath(ctx, shape.stroke);
    ctx.strokeStyle = shape.strokeColor;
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
}

export function paintBorder(ctx: CanvasRenderingContext2D, width: number, height: number, border: Border, resolve: (color: Color) => string) {
  for (const edge of borderPaths(width, height, border, resolve)) {
    tracePath(ctx, edge.commands);
    ctx.fillStyle = edge.color;
    ctx.fill();
  }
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
