import { canvasGradient } from "@/export/paintShapes.ts";
import { lineAlign } from "@/rendering/justify.ts";
import { RENDER_COLORS } from "@/rendering/colors.ts";
import { resolveFill } from "@/document/shapePath.ts";
import { rubyFontSize } from "@/rendering/ruby.ts";
import { withFontFeatures } from "@/rendering/fontFeatures.ts";
import type { BorderEdge, Color, SolidOrGradient, TextNode } from "@/document/types.ts";
import { canvasFont, CODE_CORNER_RADIUS, layoutTextLines, placedRubies, strikethroughWidth, textFragmentStyle, textLineBaseline, textLineHeight, textLinesTop, textOutline, textVerticalMetrics } from "@/rendering/textLayout.ts";
import { graphemeSegments, TEXT_PADDING } from "@/document/textLayout.ts";
import { layoutVerticalText, verticalUnderlineX } from "@/rendering/verticalLayout.ts";

/** 行を揃える基準の位置。 */
function alignmentX(node: TextNode): number {
  const { width } = node;
  switch (lineAlign(node)) {
    case "center": return width / 2;
    case "right": return width - TEXT_PADDING;
    default: return TEXT_PADDING;
  }
}

/** 幅 `width` の文字を、基準の位置 `x` に揃えたときの左端。 */
function alignedLeft(align: CanvasTextAlign, x: number, width: number): number {
  switch (align) {
    case "center": return x - width / 2;
    case "right": return x - width;
    default: return x;
  }
}

/** 描く層。縁取りのある文字は、すべての線を描いてから塗りを重ねる。 */
type TextLayer = "stroke" | "fill";

type TextPaint = string | CanvasGradient;

/** 文字の色を、描く色かグラデーションにする。縦書きで回した文字では `origin` に回転の中心を渡し、回った座標から見たグラデーションにする。 */
function textPaint(ctx: CanvasRenderingContext2D, node: TextNode, color: SolidOrGradient, resolve: (color: Color) => string, origin?: { x: number; y: number }): TextPaint {
  const fill = resolveFill(color, resolve, node.width, node.height);
  if (typeof fill === "string") return fill;
  return canvasGradient(ctx, fill, node.width, node.height, origin && (({ x, y }) => ({ x: y - origin.y, y: origin.x - x })));
}

/** `color` は塗りの色。線の色と太さは、呼び出し側が先に設定する。 */
function drawText(ctx: CanvasRenderingContext2D, layer: TextLayer, color: TextPaint, text: string, x: number, y: number) {
  if (layer === "stroke") { ctx.strokeText(text, x, y); return; }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** 線の半分は塗りの下に隠れるので、外側に見える太さの2倍で描く。 */
function setTextStroke(ctx: CanvasRenderingContext2D, { color, width }: BorderEdge, resolve: (color: Color) => string) {
  ctx.strokeStyle = resolve(color);
  ctx.lineWidth = width * 2;
  ctx.lineJoin = "round";
}

function drawSpacedText(ctx: CanvasRenderingContext2D, layer: TextLayer, color: TextPaint, text: string, x: number, y: number, spacing: number, align: CanvasTextAlign) {
  const characters = graphemeSegments(text);
  const width = ctx.measureText(text).width + characters.length * spacing;
  const left = alignedLeft(align, x, width);
  ctx.textAlign = "left";
  let prefix = "";
  characters.forEach((character, index) => {
    drawText(ctx, layer, color, character, left + ctx.measureText(prefix).width + index * spacing, y);
    prefix += character;
  });
}

/** 縦書きの文字を、編集画面と同じ位置と向きに1つずつ描く。 */
function paintVerticalText(ctx: CanvasRenderingContext2D, node: TextNode, resolve: (color: Color) => string, layer: TextLayer) {
  const backdrop = paintsBackdrop(node, layer);
  const { glyphs, runs } = layoutVerticalText(ctx, node, node.height);
  const { letterSpacing } = node.style;
  for (const run of runs) {
    const { fontSize, color, code, underline, strikethrough } = textFragmentStyle(node, run.mark);
    if (code && backdrop) {
      ctx.beginPath();
      ctx.roundRect(run.center - fontSize / 2, run.top, fontSize, run.length, CODE_CORNER_RADIUS);
      ctx.fillStyle = RENDER_COLORS.codeBackground;
      ctx.fill();
    }
    if (underline && layer === "fill") {
      const x = verticalUnderlineX(node, run);
      ctx.beginPath();
      ctx.moveTo(x, run.top);
      ctx.lineTo(x, run.top + run.length);
      ctx.strokeStyle = textPaint(ctx, node, color, resolve);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (strikethrough && layer === "fill") {
      const width = strikethroughWidth(fontSize);
      ctx.fillStyle = textPaint(ctx, node, color, resolve);
      ctx.fillRect(run.center - width / 2, run.top, width, run.length);
    }
  }
  const nativeSpacing = "letterSpacing" in ctx;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  if (layer === "stroke" && node.style.stroke) setTextStroke(ctx, node.style.stroke, resolve);
  for (const { text, x, y, rotated, mark, ruby } of glyphs) {
    const appearance = textFragmentStyle(node, mark);
    const spacing = rotated && !ruby ? letterSpacing : 0;
    ctx.font = canvasFont(appearance, ruby ? rubyFontSize(appearance.fontSize) : appearance.fontSize);
    if (nativeSpacing) ctx.letterSpacing = `${spacing}px`;
    const color = textPaint(ctx, node, appearance.color, resolve, rotated ? { x, y } : undefined);
    if (!rotated) { drawText(ctx, layer, color, text, x, y); continue; }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 2);
    if (nativeSpacing || spacing === 0) drawText(ctx, layer, color, text, 0, 0);
    else drawSpacedText(ctx, layer, color, text, 0, 0, spacing, "left");
    ctx.restore();
  }
}

/** 文字の後ろの背景を描く層か。線より後ろになるよう、縁取りがあれば線の層で描く。 */
function paintsBackdrop(node: TextNode, layer: TextLayer): boolean {
  return layer === (textOutline(node) ? "stroke" : "fill");
}

/** テキストを、編集画面と同じ折り返しと装飾で描く。枠から縁取りの太さより外にはみ出した分は切る。 */
export function paintText(ctx: CanvasRenderingContext2D, node: TextNode, resolve: (color: Color) => string) {
  const outline = textOutline(node);
  const reach = outline?.width ?? 0;
  ctx.beginPath();
  ctx.rect(-reach, -reach, node.width + reach * 2, node.height + reach * 2);
  ctx.clip();
  const layers: readonly TextLayer[] = outline ? ["stroke", "fill"] : ["fill"];
  const paint = node.style.writingMode === "vertical" ? paintVerticalText : paintHorizontalText;
  withFontFeatures(ctx, node, () => layers.forEach((layer) => paint(ctx, node, resolve, layer)));
}

function paintHorizontalText(ctx: CanvasRenderingContext2D, node: TextNode, resolve: (color: Color) => string, layer: TextLayer) {
  const { lines, nativeSpacing, letterSpacing } = layoutTextLines(ctx, node);
  const align = lineAlign(node);
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  const x = alignmentX(node);
  let top = textLinesTop(node, lines);
  const backdrop = paintsBackdrop(node, layer);
  if (layer === "stroke" && node.style.stroke) setTextStroke(ctx, node.style.stroke, resolve);
  for (const line of lines) {
    // 編集画面と同じ余白と行高の行ボックスに文字を置く。
    const y = top + textLineBaseline(ctx, node, line);
    top += textLineHeight(node, line);
    const base = textPaint(ctx, node, node.style.color, resolve);
    ctx.textAlign = align;
    if (line.fragments.length === 0) { drawText(ctx, layer, base, "", x, y); continue; }
    if (line.fragments.length === 1 && !line.fragments[0].mark && !line.fragments[0].spacing) {
      const text = line.fragments[0].text;
      if (nativeSpacing || letterSpacing === 0) drawText(ctx, layer, base, text, x, y);
      else drawSpacedText(ctx, layer, base, text, x, y, letterSpacing, align);
      continue;
    }
    let edge = alignedLeft(align, x, line.width);
    for (const fragment of line.fragments) {
      const left = edge + (fragment.shift ?? 0);
      const width = fragment.width - (fragment.after ?? 0);
      edge += fragment.width;
      const appearance = textFragmentStyle(node, fragment.mark);
      ctx.font = canvasFont(appearance, appearance.fontSize);
      ctx.textAlign = "left";
      if (appearance.code && backdrop) {
        const code = textVerticalMetrics(ctx, appearance.fontSize);
        ctx.beginPath();
        ctx.roundRect(left, y - code.ascent, width, code.ascent + code.descent, CODE_CORNER_RADIUS);
        ctx.fillStyle = RENDER_COLORS.codeBackground;
        ctx.fill();
      }
      const color = textPaint(ctx, node, appearance.color, resolve);
      const spacing = letterSpacing + (fragment.spacing ?? 0);
      if (nativeSpacing) ctx.letterSpacing = `${spacing}px`;
      if (nativeSpacing || spacing === 0) drawText(ctx, layer, color, fragment.text, left, y);
      else drawSpacedText(ctx, layer, color, fragment.text, left, y, spacing, "left");
      if (nativeSpacing) ctx.letterSpacing = `${letterSpacing}px`;
      if (layer === "stroke") continue;
      if (appearance.underline) {
        ctx.beginPath();
        ctx.moveTo(left, y + 2);
        ctx.lineTo(left + width, y + 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      if (appearance.strikethrough) {
        // WebKit は、基準線から上の高さの3分の1だけ上に線の上端を置く。
        ctx.fillRect(left, y - textVerticalMetrics(ctx, appearance.fontSize).ascent / 3, width, strikethroughWidth(appearance.fontSize));
      }
    }
  }
  for (const { text, x: left, y, fontSize, spacing, mark } of placedRubies(ctx, node, lines)) {
    const appearance = textFragmentStyle(node, mark);
    ctx.font = canvasFont(appearance, fontSize);
    const color = textPaint(ctx, node, appearance.color, resolve);
    ctx.textAlign = "left";
    if (nativeSpacing) ctx.letterSpacing = `${spacing}px`;
    if (nativeSpacing || spacing === 0) drawText(ctx, layer, color, text, left, y);
    else drawSpacedText(ctx, layer, color, text, left, y, spacing, "left");
  }
}
