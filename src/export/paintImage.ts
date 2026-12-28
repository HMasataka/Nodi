import type { ImageNode } from "@/document/types.ts";
import { imagePlacement } from "@/document/imagePlacement.ts";
import type { PngRenderEnvironment } from "@/export/renderEnvironment.ts";
import { Result } from "@praha/byethrow";
import { filterPixels, hasImageFilters } from "@/document/imageFilters.ts";
import { roundedRectPath, tracePath } from "@/document/shapePath.ts";

/** 画像を、角丸で切り抜いて描く。色調整があるときは、画素を変えてから重ねる。 */
export async function paintImage(ctx: CanvasRenderingContext2D, node: ImageNode, environment: PngRenderEnvironment): Promise<Result.Result<void, Error>> {
  tracePath(ctx, roundedRectPath(0, 0, node.width, node.height, node.style.cornerRadii));
  ctx.clip();
  const image = await environment.loadImage(node.source);
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (width === 0 || height === 0) return Result.fail(new Error(`画像を描画できません: ${node.name}`));
  const { sx, sy, sw, sh, dx, dy, dw, dh } = imagePlacement(width, height, node.width, node.height, node.style);
  if (node.style.fit === "contain") {
    ctx.fillStyle = "#eeeeee";
    ctx.fillRect(0, 0, node.width, node.height);
  }
  if (hasImageFilters(node.style.filters)) {
    const filtered = environment.createCanvas();
    filtered.width = Math.max(1, Math.round(node.width));
    filtered.height = Math.max(1, Math.round(node.height));
    const offscreen = filtered.getContext("2d", { willReadFrequently: true });
    if (!offscreen) return Result.fail(new Error("画像フィルターの描画領域を作成できません"));
    offscreen.scale(filtered.width / node.width, filtered.height / node.height);
    offscreen.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh);
    const pixels = offscreen.getImageData(0, 0, filtered.width, filtered.height);
    pixels.data.set(filterPixels(pixels.data, node.style.filters));
    offscreen.putImageData(pixels, 0, 0);
    ctx.drawImage(filtered, 0, 0, node.width, node.height);
  } else ctx.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh);
  return Result.succeed();
}
