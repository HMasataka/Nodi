import { orientPoint } from "@/document/transform.ts";
import type { PngRenderEnvironment } from "@/export/renderEnvironment.ts";
import { Result } from "@praha/byethrow";
import { alphaChannel, innerShadowAlpha, opaqueBounds, outerShadowAlpha, tintAlpha } from "@/rendering/shadowPixels.ts";
import type { Color, DocumentNode, Shadow } from "@/document/types.ts";

/**
 * 描いた要素（`layer`）に影を重ねたキャンバスを返す。外側の影は要素の下、内側の影は要素の上に描き、
 * 前の影ほど上に重ねる（編集画面の SVG フィルターと同じ順）。影の位置は要素の回転に合わせて回す。
 */
export function composeShadows(layer: HTMLCanvasElement, layerContext: CanvasRenderingContext2D, node: DocumentNode, transform: DOMMatrix,
  resolve: (color: Color) => string, environment: PngRenderEnvironment): Result.Result<HTMLCanvasElement, Error> {
  const pixels = layerContext.getImageData(0, 0, layer.width, layer.height);
  const alpha = alphaChannel(pixels.data);
  const bounds = opaqueBounds(alpha, layer.width, layer.height);
  if (!bounds) return Result.succeed(layer);
  const group = environment.createCanvas();
  group.width = layer.width;
  group.height = layer.height;
  const groupContext = group.getContext("2d");
  if (!groupContext) return Result.fail(new Error("影の描画領域を作成できません"));
  const scale = Math.sqrt(Math.abs(transform.a * transform.d - transform.b * transform.c));
  // 要素の座標での量を、書き出しの画素の量に直す。編集画面の SVG フィルターと同じく、影のずれも要素と一緒に裏返して回す。
  const offsetOf = (shadow: Shadow) => {
    const { x, y } = orientPoint({ x: shadow.offsetX, y: shadow.offsetY }, node);
    return { dx: x * transform.a + y * transform.c, dy: x * transform.b + y * transform.d };
  };
  // 影の形を、範囲 `region` だけ切り出して計算し、色を付けて `at` に描く。
  const paintRegion = (region: { left: number; top: number; right: number; bottom: number }, shape: (cropped: Float32Array, width: number, height: number) => Float32Array, color: string, at: { x: number; y: number }) => {
    const width = region.right - region.left;
    const height = region.bottom - region.top;
    if (width <= 0 || height <= 0) return true;
    const cropped = new Float32Array(width * height);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const sx = region.left + x;
      const sy = region.top + y;
      cropped[y * width + x] = sx >= 0 && sy >= 0 && sx < layer.width && sy < layer.height ? alpha[sy * layer.width + sx] : 0;
    }
    const tile = environment.createCanvas();
    tile.width = width;
    tile.height = height;
    const tileContext = tile.getContext("2d");
    if (!tileContext) return false;
    const image = tileContext.createImageData(width, height);
    image.data.set(tintAlpha(shape(cropped, width, height), color));
    tileContext.putImageData(image, 0, 0);
    groupContext.drawImage(tile, at.x, at.y);
    return true;
  };
  const outers = node.shadows.filter((shadow) => shadow.kind === "outer").reverse();
  const inners = node.shadows.filter((shadow) => shadow.kind === "inner").reverse();
  for (const shadow of outers) {
    const sigma = shadow.blur / 2 * scale;
    const spread = shadow.spread * scale;
    const reach = Math.ceil(sigma * 3 + Math.max(0, spread)) + 1;
    const region = { left: bounds.left - reach, top: bounds.top - reach, right: bounds.right + reach, bottom: bounds.bottom + reach };
    const { dx, dy } = offsetOf(shadow);
    if (!paintRegion(region, (cropped, width, height) => outerShadowAlpha(cropped, width, height, sigma, spread), resolve(shadow.color), { x: region.left + dx, y: region.top + dy })) {
      return Result.fail(new Error("影の描画領域を作成できません"));
    }
  }
  groupContext.drawImage(layer, 0, 0);
  for (const shadow of inners) {
    const { dx, dy } = offsetOf(shadow);
    const sigma = shadow.blur / 2 * scale;
    if (!paintRegion(bounds, (cropped, width, height) => innerShadowAlpha(cropped, width, height, dx, dy, sigma, shadow.spread * scale), resolve(shadow.color), { x: bounds.left, y: bounds.top })) {
      return Result.fail(new Error("影の描画領域を作成できません"));
    }
  }
  return Result.succeed(group);
}
