import type { Grain } from "@/document/types.ts";
import type { PngRenderEnvironment } from "@/export/renderEnvironment.ts";
import { Result } from "@praha/byethrow";
import { drawGrainTile, GRAIN_TILE_SCALE } from "@/rendering/grain.ts";
import { invertTransform, transformedCorners } from "@/document/transform.ts";

/** 描いた要素（`layer`）の、描かれている部分だけに粒を重ねる。`orient` は、原点を要素の左上に、向きを要素に合わせる。 */
export function paintGrain(layer: HTMLCanvasElement, layerContext: CanvasRenderingContext2D, grain: Grain, environment: PngRenderEnvironment, orient: (ctx: CanvasRenderingContext2D) => void): Result.Result<void, Error> {
  const failed = () => Result.fail(new Error("ノイズの描画領域を作成できません"));
  const tile = environment.createCanvas();
  if (!drawGrainTile(tile, grain, "both")) return failed();
  const grains = environment.createCanvas();
  grains.width = layer.width;
  grains.height = layer.height;
  const context = grains.getContext("2d");
  const pattern = context?.createPattern(tile, "repeat");
  if (!context || !pattern) return failed();
  const { a, b, c, d, e, f } = layerContext.getTransform();
  context.setTransform(a, b, c, d, e, f);
  orient(context);
  context.scale(1 / GRAIN_TILE_SCALE, 1 / GRAIN_TILE_SCALE);
  // 要素からはみ出した子や影の前まで届くよう、描画領域の全体を塗る。
  const corners = transformedCorners(invertTransform(context.getTransform()), layer.width, layer.height);
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  context.fillStyle = pattern;
  context.fillRect(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalCompositeOperation = "destination-in";
  context.drawImage(layer, 0, 0);
  layerContext.save();
  layerContext.setTransform(1, 0, 0, 1, 0, 0);
  layerContext.drawImage(grains, 0, 0);
  layerContext.restore();
  return Result.succeed();
}
