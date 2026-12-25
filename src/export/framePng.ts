import { absoluteGeometry } from "@/document/geometry.ts";
import { blurPixels } from "@/document/blur.ts";
import { errorMessage } from "@/document/errors.ts";
import { graphemeSegments } from "@/document/textLayout.ts";
import { iconShape } from "@/document/iconLibrary.ts";
import { imagePlacement } from "@/document/imagePlacement.ts";
import { loadEmbeddedFonts } from "@/rendering/fontLoader.ts";
import { orientPoint } from "@/document/transform.ts";
import { RENDER_COLORS } from "@/rendering/colors.ts";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { resolveDocumentLayout } from "@/document/layout.ts";
import { Result } from "@praha/byethrow";
import { STROKE_MITER_LIMIT } from "@/document/stroke.ts";
import { alphaChannel, innerShadowAlpha, opaqueBounds, outerShadowAlpha, tintAlpha } from "@/rendering/shadowPixels.ts";
import { applyAnimations, applyScrollAnimations } from "@/document/animation.ts";
import { type Border, type Color, type Document, type DocumentNode, type EmbeddedFont, type FrameNode, type IconNode, NOTE_STYLE, type Shadow } from "@/document/types.ts";
import { borderPaths, boxShape, ellipseShape, roundedRectPath, type ShapePaths, tracePath, vectorShape } from "@/document/shapePath.ts";
import { createColorResolver, type ThemedColorResolver } from "@/document/colorRef.ts";
import { createLayoutMeasure, layoutTextLines, textFragmentStyle } from "@/rendering/textLayout.ts";
import { exportableNotes, noteText } from "@/document/notes.ts";
import { filterPixels, hasImageFilters } from "@/document/imageFilters.ts";
import { findNode, inheritedTheme } from "@/document/commands/index.ts";
import { maskGroups, maskPath } from "@/document/masks.ts";

export interface PngRenderEnvironment {
  createCanvas(): HTMLCanvasElement;
  loadImage(source: string): Promise<HTMLImageElement>;
  /** 埋め込んだフォントを読み込み終わるまで待つ。省略時は待たない。 */
  loadFonts?(fonts: readonly EmbeddedFont[]): Promise<Result.Result<void, Error>>;
}

const browserEnvironment: PngRenderEnvironment = {
  createCanvas: () => document.createElement("canvas"),
  loadImage: async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    return image;
  },
  loadFonts: loadEmbeddedFonts,
};

function drawSpacedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, align: CanvasTextAlign) {
  const characters = graphemeSegments(text);
  const width = ctx.measureText(text).width + characters.length * spacing;
  const left = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
  ctx.textAlign = "left";
  let prefix = "";
  characters.forEach((character, index) => {
    ctx.fillText(character, left + ctx.measureText(prefix).width + index * spacing, y);
    prefix += character;
  });
}

function paintShape(ctx: CanvasRenderingContext2D, shape: ShapePaths, width: number, height: number) {
  if (shape.fillColor !== null) {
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

function paintBorder(ctx: CanvasRenderingContext2D, width: number, height: number, border: Border, resolve: (color: Color) => string) {
  for (const edge of borderPaths(width, height, border, resolve)) {
    tracePath(ctx, edge.commands);
    ctx.fillStyle = edge.color;
    ctx.fill();
  }
}

// 編集画面の iconSvg と同じく、線の端と角を丸めて線を引き、塗る部分を重ねる。
function paintIcon(ctx: CanvasRenderingContext2D, node: IconNode, resolve: (color: Color) => string) {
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

async function paintChildren(ctx: CanvasRenderingContext2D, nodes: DocumentNode[], environment: PngRenderEnvironment, resolve: ThemedColorResolver): Promise<Result.Result<void, Error>> {
  for (const group of maskGroups(nodes)) {
    if (group.mask) {
      ctx.save();
      tracePath(ctx, maskPath(group.mask));
      ctx.clip();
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

/**
 * 描いた要素（`layer`）に影を重ねたキャンバスを返す。外側の影は要素の下、内側の影は要素の上に描き、
 * 前の影ほど上に重ねる（編集画面の SVG フィルターと同じ順）。影の位置は要素の回転に合わせて回す。
 */
function composeShadows(layer: HTMLCanvasElement, layerContext: CanvasRenderingContext2D, node: DocumentNode, transform: DOMMatrix,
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

async function paintNode(ctx: CanvasRenderingContext2D, node: DocumentNode, environment: PngRenderEnvironment, inherited: ThemedColorResolver): Promise<Result.Result<void, Error>> {
  // テーマを指定したフレームは、自身と子孫の色参照をそのテーマで解決する（編集画面と同じ規則）。
  const resolve = node.type === "frame" ? inherited.withTheme(node.theme) : inherited;
  if (node.opacity === 0) return Result.succeed();
  if (node.opacity < 1 || node.shadows.length > 0 || node.blur > 0) {
    // 描画済みのグループをぼかしてから影を付け、最後に透明度を一度だけ掛ける。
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
    const painted = await paintNode(layerContext, { ...node, opacity: 1, shadows: [], blur: 0 }, environment, resolve);
    if (Result.isFailure(painted)) return painted;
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
      ctx.drawImage(composed.value, -padding, -padding);
    } finally {
      ctx.restore();
    }
    return Result.succeed();
  }
  ctx.save();
  ctx.translate(node.x, node.y);
  // 編集画面と同じく、中心を軸に裏返してから回す（nodeTransform と同じ順）。
  if (node.rotation !== 0 || node.flipX || node.flipY) {
    ctx.translate(node.width / 2, node.height / 2);
    if (node.rotation !== 0) ctx.rotate(node.rotation * Math.PI / 180);
    if (node.flipX || node.flipY) ctx.scale(node.flipX ? -1 : 1, node.flipY ? -1 : 1);
    ctx.translate(-node.width / 2, -node.height / 2);
  }
  try {
    if (node.type === "frame") {
      const shape = boxShape(node.width, node.height, node.style, resolve);
      paintShape(ctx, shape, node.width, node.height);
      if (node.clipContent) {
        tracePath(ctx, shape.fill);
        ctx.clip();
      }
      const painted = await paintChildren(ctx, node.children, environment, resolve);
      if (Result.isFailure(painted)) return painted;
      paintBorder(ctx, node.width, node.height, node.style.border, resolve);
    } else if (node.type === "rectangle") {
      paintShape(ctx, boxShape(node.width, node.height, node.style, resolve), node.width, node.height);
      paintBorder(ctx, node.width, node.height, node.style.border, resolve);
    } else if (node.type === "ellipse") {
      paintShape(ctx, ellipseShape(node.width, node.height, node.style, resolve), node.width, node.height);
    } else if (node.type === "path") {
      paintShape(ctx, vectorShape(node, resolve), node.width, node.height);
    } else if (node.type === "icon") {
      paintIcon(ctx, node, resolve);
    } else if (node.type === "note") {
      // 編集画面の札と同じ地と角丸に、本文をテキストと同じ描き方で重ねる。
      ctx.beginPath();
      ctx.roundRect(0, 0, node.width, node.height, NOTE_STYLE.cornerRadius);
      ctx.fillStyle = NOTE_STYLE.background;
      ctx.fill();
      ctx.clip();
      const painted = await paintNode(ctx, noteText(node), environment, resolve);
      if (Result.isFailure(painted)) return painted;
    } else if (node.type === "text") {
      ctx.beginPath();
      ctx.rect(0, 0, node.width, node.height);
      ctx.clip();
      const { lines, nativeSpacing, letterSpacing } = layoutTextLines(ctx, node);
      ctx.textAlign = node.style.textAlign;
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = resolve(node.style.color);
      const x = node.style.textAlign === "center" ? node.width / 2 : node.style.textAlign === "right" ? node.width - 2 : 2;
      const lineHeight = node.style.fontSize * node.style.lineHeight;
      const metrics = ctx.measureText("Mg");
      const ascent = metrics.fontBoundingBoxAscent ?? node.style.fontSize;
      const descent = metrics.fontBoundingBoxDescent ?? node.style.fontSize * 0.35;
      // CSS の 2px padding と設定された行高に合わせて行ボックス内に文字を置く。
      const baseline = 2 + (lineHeight - ascent - descent) / 2 + ascent;
      lines.forEach((line, index) => {
        const y = baseline + index * lineHeight;
        ctx.textAlign = node.style.textAlign;
        if (line.fragments.length === 0) { ctx.fillText("", x, y); return; }
        if (line.fragments.length === 1 && !line.fragments[0].mark) {
          const text = line.fragments[0].text;
          if (nativeSpacing || letterSpacing === 0) ctx.fillText(text, x, y);
          else drawSpacedText(ctx, text, x, y, letterSpacing, node.style.textAlign);
          return;
        }
        let left = node.style.textAlign === "center" ? (node.width - line.width) / 2
          : node.style.textAlign === "right" ? node.width - 2 - line.width : 2;
        for (const fragment of line.fragments) {
          const appearance = textFragmentStyle(node, fragment.mark);
          ctx.font = `${appearance.fontWeight} ${node.style.fontSize}px ${appearance.fontFamily}`;
          ctx.textAlign = "left";
          if (appearance.code) {
            const bounds = ctx.measureText("Mg");
            const ascent = bounds.fontBoundingBoxAscent ?? node.style.fontSize;
            const descent = bounds.fontBoundingBoxDescent ?? node.style.fontSize * 0.35;
            ctx.beginPath();
            ctx.roundRect(left, y - ascent, fragment.width, ascent + descent, 3);
            ctx.fillStyle = RENDER_COLORS.codeBackground;
            ctx.fill();
          }
          ctx.fillStyle = resolve(appearance.color);
          if (nativeSpacing || letterSpacing === 0) ctx.fillText(fragment.text, left, y);
          else drawSpacedText(ctx, fragment.text, left, y, letterSpacing, "left");
          if (appearance.underline) {
            ctx.beginPath();
            ctx.moveTo(left, y + 2);
            ctx.lineTo(left + fragment.width, y + 2);
            ctx.strokeStyle = resolve(appearance.color);
            ctx.lineWidth = 1;
            ctx.stroke();
          }
          left += fragment.width;
        }
      });
    } else if (node.type === "image") {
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
    }
    return Result.succeed();
  } finally {
    ctx.restore();
  }
}

export interface PngRenderOptions {
  timeMs?: number;
  scrollProgress?: number;
}

/** 文書の中のフレームを PNG に描く。文書全体を解決してから取り出すため、親の並び・テーマ・変数は編集画面と同じになる。 */
export async function renderFramePng(document: Document, frameId: string, environment: PngRenderEnvironment = browserEnvironment, options: PngRenderOptions = {}): Promise<Result.Result<Blob, Error>> {
  try {
    const canvas = environment.createCanvas();
    const ctx = canvas.getContext("2d");
    if (!ctx) return Result.fail(new Error("PNG の描画領域を作成できません"));
    // 測る前に埋め込んだフォントを読み込み、編集画面と同じ字形・寸法で描く。
    if (document.fonts?.length && environment.loadFonts) {
      const loaded = await environment.loadFonts(document.fonts);
      if (Result.isFailure(loaded)) return loaded;
    }
    const resolved = resolveDocumentLayout(resolveDocumentInstances(document), { measure: createLayoutMeasure(ctx) });
    const frame = findNode(resolved, frameId);
    const bounds = absoluteGeometry(resolved, frameId);
    if (!frame || !bounds) return Result.fail(new Error(`要素が見つかりません: ${frameId}`));
    if (frame.type !== "frame") return Result.fail(new Error(`フレームではありません: ${frameId}`));
    canvas.width = Math.round(frame.width);
    canvas.height = Math.round(frame.height);
    const resolve = createColorResolver(document.palette).withTheme(inheritedTheme(resolved, frameId));
    // 指定した時刻（状態）のアニメーションを適用してから描画する。
    const timeMs = options.timeMs ?? 0;
    const animated = applyScrollAnimations(applyAnimations({ version: 1, children: [{ ...frame, x: 0, y: 0 }], palette: document.palette, spacing: [], components: [] }, timeMs, () => new Set(["load"])), options.scrollProgress ?? 0).children[0] as FrameNode;
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.clip();
    const painted = await paintNode(ctx, animated, environment, resolve);
    if (Result.isFailure(painted)) return painted;
    // メモはアニメーションしないので、解決した位置のまま最前面に描く。
    for (const note of exportableNotes(resolved, bounds)) {
      const paintedNote = await paintNode(ctx, note, environment, resolve);
      if (Result.isFailure(paintedNote)) return paintedNote;
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return blob ? Result.succeed(blob) : Result.fail(new Error("PNG を生成できません"));
  } catch (error) {
    return Result.fail(new Error(`PNG を生成できません: ${errorMessage(error)}`));
  }
}
