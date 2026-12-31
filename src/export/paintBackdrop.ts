import type { BackdropNode } from "@/document/backdrop.ts";
import { blurPixels } from "@/document/blur.ts";
import { invertTransform } from "@/document/transform.ts";
import type { RenderEnvironment } from "@/export/renderEnvironment.ts";
import { Result } from "@praha/byethrow";
import { tracePath } from "@/document/shapePath.ts";
import { maskOutline, maskRule } from "@/document/masks.ts";

/** 要素の後ろに描いてあるものを、要素の形の中だけぼかす。`ctx` の原点と向きは要素に合わせておく。 */
export function paintBackdrop(ctx: CanvasRenderingContext2D, node: BackdropNode, sigma: number, environment: RenderEnvironment): Result.Result<void, Error> {
  const region = environment.createCanvas();
  region.width = Math.ceil(node.width);
  region.height = Math.ceil(node.height);
  const context = region.getContext("2d");
  if (!context) return Result.fail(new Error("背景ぼかしの描画領域を作成できません"));
  // 編集画面と同じく、要素の向きに合わせた枠の中だけを写してぼかす。
  const { a, b, c, d, e, f } = invertTransform(ctx.getTransform());
  context.setTransform(a, b, c, d, e, f);
  for (const canvas of [...environment.beneath ?? [], ctx.canvas]) context.drawImage(canvas, 0, 0);
  const pixels = context.getImageData(0, 0, region.width, region.height);
  pixels.data.set(blurPixels(pixels.data, region.width, region.height, sigma, "inside"));
  context.putImageData(pixels, 0, 0);
  environment.onBackdrop?.(region);
  ctx.save();
  tracePath(ctx, maskOutline(node));
  ctx.clip(maskRule(node));
  ctx.globalAlpha *= node.opacity;
  ctx.drawImage(region, 0, 0);
  ctx.restore();
  return Result.succeed();
}

/** 要素の中を別のキャンバスに描くときの環境。不透明度・ぼかし・影・描画モードのある要素の中では、外側に描いたものをぼかす背景に含めない（CSS の backdrop-filter と同じ範囲）。 */
export function layerEnvironment(ctx: CanvasRenderingContext2D, node: { opacity: number; blur: number; shadows: readonly unknown[]; blendMode?: string }, environment: RenderEnvironment): RenderEnvironment {
  const isolated = node.opacity < 1 || node.blur > 0 || node.shadows.length > 0 || node.blendMode !== undefined;
  return { ...environment, beneath: isolated ? [] : [...environment.beneath ?? [], ctx.canvas] };
}

