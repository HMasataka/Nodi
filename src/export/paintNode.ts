import { blurPixels } from "@/document/blur.ts";
import { composeShadows } from "@/export/composeShadows.ts";
import { noteText } from "@/document/notes.ts";
import { paintGrain } from "@/export/paintGrain.ts";
import { paintImage } from "@/export/paintImage.ts";
import { paintText } from "@/export/paintText.ts";
import type { RenderEnvironment } from "@/export/renderEnvironment.ts";
import { Result } from "@praha/byethrow";
import type { ThemedColorResolver } from "@/document/colorRef.ts";
import { blursBackdrop, canBlurBackdrop } from "@/document/backdrop.ts";
import { boxShape, ellipseShape, tracePath, vectorShape } from "@/document/shapePath.ts";
import { composeTransform, isSkewed, nodeTransform, type Transform } from "@/document/transform.ts";
import { contentArea, effectReach, expand } from "@/export/contentArea.ts";
import { type DocumentNode, type FrameNode, NOTE_STYLE, type NoteNode } from "@/document/types.ts";
import { hasBlendedChild, maskGroups, type MaskNode, maskPath, maskRule, maskText } from "@/document/masks.ts";
import { layerEnvironment, paintBackdrop } from "@/export/paintBackdrop.ts";
import { paintBorder, paintIcon, paintShape } from "@/export/paintShapes.ts";

/** 要素とその子孫を、不透明度・ぼかし・影・ノイズ・描画モード・回転・反転を含めて描く。 */
export async function paintNode(ctx: CanvasRenderingContext2D, node: DocumentNode, environment: RenderEnvironment, inherited: ThemedColorResolver): Promise<Result.Result<void, Error>> {
  // テーマを指定したフレームは、自身と子孫の色参照をそのテーマで解決する（編集画面と同じ規則）。
  const resolve = node.type === "frame" ? inherited.withTheme(node.theme) : inherited;
  if (node.opacity === 0) return Result.succeed();
  if (canBlurBackdrop(node) && node.backdropBlur !== undefined) {
    ctx.save();
    orientContext(ctx, node);
    const blurred = paintBackdrop(ctx, node, node.backdropBlur, environment);
    ctx.restore();
    if (Result.isFailure(blurred)) return blurred;
  }
  const blended = node.blendMode !== undefined || (node.type === "frame" && hasBlendedChild(node));
  if ((node.blur > 0 || node.shadows.length > 0) && !keepsShape(composeTransform(ctx.getTransform(), nodeTransform(node)))) return paintUpright(ctx, node, environment, resolve);
  if (node.opacity < 1 || node.shadows.length > 0 || node.blur > 0 || node.grain || blended) return paintWithEffects(ctx, node, environment, resolve);
  return paintInPlace(ctx, node, environment, resolve);
}

/** 縦横の比と直角を保つ変換か。傾斜を含むと保たない。 */
function keepsShape({ a, b, c, d }: Transform): boolean {
  return Math.abs(a * c + b * d) < 1e-6 && Math.abs(a * a + b * b - c * c - d * d) < 1e-6;
}

/** 傾いた要素のぼかしと影を描く。編集画面では傾ける前の形に掛かるので、まっすぐな向きで別のキャンバスに描き終えてから、傾けて重ねる。 */
async function paintUpright(ctx: CanvasRenderingContext2D, node: DocumentNode, environment: RenderEnvironment, resolve: ThemedColorResolver): Promise<Result.Result<void, Error>> {
  const { left, top, right, bottom } = expand(contentArea(node), effectReach(node));
  const [x, y] = [Math.floor(left), Math.floor(top)];
  const layer = environment.createCanvas();
  // shortcut: 傾ける前の形を等倍で描くので、影だけを付けた要素も輪郭が少しやわらかくなる。気になるときは、大きく描いてから縮める。
  layer.width = Math.ceil(right) - x;
  layer.height = Math.ceil(bottom) - y;
  const context = layer.getContext("2d");
  if (!context) return Result.fail(new Error("傾けた要素の描画領域を作成できません"));
  context.translate(-x, -y);
  const upright = { ...node, x: 0, y: 0, rotation: 0, skewX: undefined, skewY: undefined, flipX: undefined, flipY: undefined, opacity: 1, blendMode: undefined };
  if ("backdropBlur" in upright) upright.backdropBlur = undefined;
  const painted = await paintNode(context, upright, layerEnvironment(ctx, node, environment), resolve);
  if (Result.isFailure(painted)) return painted;
  ctx.save();
  orientContext(ctx, node);
  ctx.globalAlpha *= node.opacity;
  if (node.blendMode) ctx.globalCompositeOperation = node.blendMode;
  ctx.drawImage(layer, x, y);
  ctx.restore();
  return Result.succeed();
}

/** 原点を要素の左上に、向きを要素に合わせる。編集画面と同じ順で、中心を軸に掛ける（nodeTransform と同じ）。 */
function orientContext(ctx: CanvasRenderingContext2D, node: DocumentNode) {
  ctx.translate(node.x, node.y);
  if (node.rotation === 0 && !isSkewed(node) && !node.flipX && !node.flipY) return;
  ctx.translate(node.width / 2, node.height / 2);
  if (node.rotation !== 0) ctx.rotate(node.rotation * Math.PI / 180);
  if (node.skewX) ctx.transform(1, 0, Math.tan(node.skewX * Math.PI / 180), 1, 0, 0);
  if (node.skewY) ctx.transform(1, Math.tan(node.skewY * Math.PI / 180), 0, 1, 0, 0);
  if (node.flipX || node.flipY) ctx.scale(node.flipX ? -1 : 1, node.flipY ? -1 : 1);
  ctx.translate(-node.width / 2, -node.height / 2);
}

async function paintInPlace(ctx: CanvasRenderingContext2D, node: DocumentNode, environment: RenderEnvironment, resolve: ThemedColorResolver): Promise<Result.Result<void, Error>> {
  ctx.save();
  orientContext(ctx, node);
  try {
    return await paintContents(ctx, node, environment, resolve);
  } finally {
    ctx.restore();
  }
}

// 不透明度・ぼかし・影・ノイズ・描画モードのある要素と、中で色を混ぜるフレームを、別のキャンバスに描いてから重ねる。
async function paintWithEffects(ctx: CanvasRenderingContext2D, node: DocumentNode, environment: RenderEnvironment, resolve: ThemedColorResolver): Promise<Result.Result<void, Error>> {
  // 描画済みのグループに粒を重ね、ぼかしてから影を付け、最後に透明度を一度だけ掛け、下の色と混ぜる。
  // 画面外の投影元やぼかしの縁が失われないように余白を設ける。
  const shadowReach = Math.max(0, ...node.shadows.map((shadow) => Math.abs(shadow.offsetX) + Math.abs(shadow.offsetY) + shadow.blur * 1.5 + Math.max(0, shadow.spread)));
  const padding = Math.ceil(node.blur * 3 + shadowReach + (node.blur > 0 || node.shadows.length > 0 ? 2 : 0));
  const layer = environment.createCanvas();
  layer.width = ctx.canvas.width + padding * 2;
  layer.height = ctx.canvas.height + padding * 2;
  const layerContext = layer.getContext("2d");
  if (!layerContext) return Result.fail(new Error("不透明度の描画領域を作成できません"));
  const transform = ctx.getTransform();
  layerContext.setTransform(transform.a, transform.b, transform.c, transform.d, transform.e + padding, transform.f + padding);
  const painted = await paintInPlace(layerContext, node, layerEnvironment(ctx, node, environment), resolve);
  if (Result.isFailure(painted)) return painted;
  if (node.grain) {
    const grained = paintGrain(layer, layerContext, node.grain, environment, (context) => orientContext(context, node));
    if (Result.isFailure(grained)) return grained;
  }
  if (node.blur > 0) {
    const pixels = layerContext.getImageData(0, 0, layer.width, layer.height);
    pixels.data.set(blurPixels(pixels.data, layer.width, layer.height, node.blur));
    layerContext.putImageData(pixels, 0, 0);
  }
  const composed = node.shadows.length > 0 ? composeShadows(layer, layerContext, node, transform, resolve, environment) : Result.succeed(layer);
  if (Result.isFailure(composed)) return composed;
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha *= node.opacity;
    if (node.blendMode) ctx.globalCompositeOperation = node.blendMode;
    ctx.drawImage(composed.value, -padding, -padding);
  } finally {
    ctx.restore();
  }
  return Result.succeed();
}

// 種類ごとの描画。要素の左上を原点にして呼ぶ。
async function paintContents(ctx: CanvasRenderingContext2D, node: DocumentNode, environment: RenderEnvironment, resolve: ThemedColorResolver): Promise<Result.Result<void, Error>> {
  switch (node.type) {
    case "frame": return paintFrame(ctx, node, environment, resolve);
    case "image": return paintImage(ctx, node, environment);
    case "note": return paintNote(ctx, node, environment, resolve);
    case "text":
      paintText(ctx, node, resolve);
      break;
    case "rectangle": {
      const painted = paintShape(ctx, boxShape(node.width, node.height, node.style, resolve), node.width, node.height, environment);
      if (Result.isFailure(painted)) return painted;
      paintBorder(ctx, node.width, node.height, node.style, resolve);
      break;
    }
    case "ellipse": return paintShape(ctx, ellipseShape(node.width, node.height, node.style, resolve), node.width, node.height, environment);
    case "path": return paintShape(ctx, vectorShape(node, resolve), node.width, node.height, environment);
    case "icon":
      paintIcon(ctx, node, resolve);
      break;
    // インスタンスは、描く前に定義の要素に置き換えられている。
    case "instance":
      break;
    default: node satisfies never;
  }
  return Result.succeed();
}

async function paintFrame(ctx: CanvasRenderingContext2D, node: FrameNode, environment: RenderEnvironment, resolve: ThemedColorResolver): Promise<Result.Result<void, Error>> {
  const shape = boxShape(node.width, node.height, node.style, resolve);
  const shaped = paintShape(ctx, shape, node.width, node.height, environment);
  if (Result.isFailure(shaped)) return shaped;
  if (node.clipContent) {
    tracePath(ctx, shape.fill);
    ctx.clip();
  }
  const painted = await paintChildren(ctx, node.children, environment, resolve);
  if (Result.isFailure(painted)) return painted;
  paintBorder(ctx, node.width, node.height, node.style, resolve);
  return Result.succeed();
}

// 編集画面の札と同じ地と角丸に、本文をテキストと同じ描き方で重ねる。
async function paintNote(ctx: CanvasRenderingContext2D, node: NoteNode, environment: RenderEnvironment, resolve: ThemedColorResolver): Promise<Result.Result<void, Error>> {
  ctx.beginPath();
  ctx.roundRect(0, 0, node.width, node.height, NOTE_STYLE.cornerRadius);
  ctx.fillStyle = NOTE_STYLE.background;
  ctx.fill();
  ctx.clip();
  return paintNode(ctx, noteText(node), environment, resolve);
}

/** 切り抜く中身を別のキャンバスに描いてから、マスクの形を残して重ねる。Canvas の clip にできない文字と、マスクの外をぼかす背景に含めない要素に使う。下の色と混ぜる要素は、編集画面と同じく1つずつ切り抜いてから混ぜる。 */
async function paintInsideMask(ctx: CanvasRenderingContext2D, mask: MaskNode, nodes: DocumentNode[], environment: RenderEnvironment, resolve: ThemedColorResolver): Promise<Result.Result<void, Error>> {
  const layer = () => {
    const canvas = environment.createCanvas();
    canvas.width = ctx.canvas.width;
    canvas.height = ctx.canvas.height;
    const context = canvas.getContext("2d");
    context?.setTransform(ctx.getTransform());
    return context ? { canvas, context } : null;
  };
  const silhouette = layer();
  if (!silhouette) return Result.fail(new Error("マスクの描画領域を作成できません"));
  if (mask.type === "text") {
    orientContext(silhouette.context, mask);
    paintText(silhouette.context, maskText(mask), resolve);
  } else {
    tracePath(silhouette.context, maskPath(mask));
    silhouette.context.fill(maskRule(mask));
  }
  const groups = nodes.some((node) => node.blendMode) ? nodes.map((node) => [node]) : [nodes];
  for (const group of groups) {
    const contents = layer();
    if (!contents) return Result.fail(new Error("マスクの描画領域を作成できません"));
    for (const node of group) {
      const painted = await paintNode(contents.context, { ...node, blendMode: undefined }, { ...environment, beneath: [] }, resolve);
      if (Result.isFailure(painted)) return painted;
    }
    contents.context.setTransform(1, 0, 0, 1, 0, 0);
    contents.context.globalCompositeOperation = "destination-in";
    contents.context.drawImage(silhouette.canvas, 0, 0);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (group[0]?.blendMode) ctx.globalCompositeOperation = group[0].blendMode;
    ctx.drawImage(contents.canvas, 0, 0);
    ctx.restore();
  }
  return Result.succeed();
}

async function paintChildren(ctx: CanvasRenderingContext2D, nodes: DocumentNode[], environment: RenderEnvironment, resolve: ThemedColorResolver): Promise<Result.Result<void, Error>> {
  for (const group of maskGroups(nodes)) {
    if (group.mask && (group.mask.type === "text" || group.children.some(blursBackdrop))) {
      const painted = await paintInsideMask(ctx, group.mask, group.children, environment, resolve);
      if (Result.isFailure(painted)) return painted;
      continue;
    }
    if (group.mask) {
      ctx.save();
      tracePath(ctx, maskPath(group.mask));
      ctx.clip(maskRule(group.mask));
    }
    try {
      for (const child of group.children) {
        const painted = await paintNode(ctx, child, environment, resolve);
        if (Result.isFailure(painted)) return painted;
      }
    } finally {
      if (group.mask) ctx.restore();
    }
  }
  return Result.succeed();
}
