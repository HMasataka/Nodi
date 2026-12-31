import { lineAlign } from "@/rendering/justify.ts";
import { RENDER_COLORS } from "@/rendering/colors.ts";
import { rubyFontSize } from "@/rendering/ruby.ts";
import { withFontFeatures } from "@/rendering/fontFeatures.ts";
import { canvasFont, CODE_CORNER_RADIUS, layoutTextLines, placedRubies, strikethroughWidth, textFragmentStyle, textLineBaseline, textLineHeight, textLinesTop, textVerticalMetrics } from "@/rendering/textLayout.ts";
import type { Color, TextNode } from "@/document/types.ts";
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

function drawSpacedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, align: CanvasTextAlign) {
  const characters = graphemeSegments(text);
  const width = ctx.measureText(text).width + characters.length * spacing;
  const left = alignedLeft(align, x, width);
  ctx.textAlign = "left";
  let prefix = "";
  characters.forEach((character, index) => {
    ctx.fillText(character, left + ctx.measureText(prefix).width + index * spacing, y);
    prefix += character;
  });
}

/** 縦書きの文字を、編集画面と同じ位置と向きに1つずつ描く。 */
function paintVerticalText(ctx: CanvasRenderingContext2D, node: TextNode, resolve: (color: Color) => string) {
  const { glyphs, runs } = layoutVerticalText(ctx, node, node.height);
  const { letterSpacing } = node.style;
  for (const run of runs) {
    const { fontSize, color, code, underline, strikethrough } = textFragmentStyle(node, run.mark);
    if (code) {
      ctx.beginPath();
      ctx.roundRect(run.center - fontSize / 2, run.top, fontSize, run.length, CODE_CORNER_RADIUS);
      ctx.fillStyle = RENDER_COLORS.codeBackground;
      ctx.fill();
    }
    if (underline) {
      const x = verticalUnderlineX(node, run);
      ctx.beginPath();
      ctx.moveTo(x, run.top);
      ctx.lineTo(x, run.top + run.length);
      ctx.strokeStyle = resolve(color);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (strikethrough) {
      const width = strikethroughWidth(fontSize);
      ctx.fillStyle = resolve(color);
      ctx.fillRect(run.center - width / 2, run.top, width, run.length);
    }
  }
  const nativeSpacing = "letterSpacing" in ctx;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  for (const { text, x, y, rotated, mark, ruby } of glyphs) {
    const appearance = textFragmentStyle(node, mark);
    const spacing = rotated && !ruby ? letterSpacing : 0;
    ctx.font = canvasFont(appearance, ruby ? rubyFontSize(appearance.fontSize) : appearance.fontSize);
    if (nativeSpacing) ctx.letterSpacing = `${spacing}px`;
    ctx.fillStyle = resolve(appearance.color);
    if (!rotated) { ctx.fillText(text, x, y); continue; }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 2);
    if (nativeSpacing || spacing === 0) ctx.fillText(text, 0, 0);
    else drawSpacedText(ctx, text, 0, 0, spacing, "left");
    ctx.restore();
  }
}

/** テキストを、編集画面と同じ折り返しと装飾で描く。はみ出した分は切る。 */
export function paintText(ctx: CanvasRenderingContext2D, node: TextNode, resolve: (color: Color) => string) {
  ctx.beginPath();
  ctx.rect(0, 0, node.width, node.height);
  ctx.clip();
  withFontFeatures(ctx, node, () => node.style.writingMode === "vertical" ? paintVerticalText(ctx, node, resolve) : paintHorizontalText(ctx, node, resolve));
}

function paintHorizontalText(ctx: CanvasRenderingContext2D, node: TextNode, resolve: (color: Color) => string) {
  const { lines, nativeSpacing, letterSpacing } = layoutTextLines(ctx, node);
  const align = lineAlign(node);
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  const x = alignmentX(node);
  let top = textLinesTop(node, lines);
  for (const line of lines) {
    // 編集画面と同じ余白と行高の行ボックスに文字を置く。
    const y = top + textLineBaseline(ctx, node, line);
    top += textLineHeight(node, line);
    ctx.fillStyle = resolve(node.style.color);
    ctx.textAlign = align;
    if (line.fragments.length === 0) { ctx.fillText("", x, y); continue; }
    if (line.fragments.length === 1 && !line.fragments[0].mark && !line.fragments[0].spacing) {
      const text = line.fragments[0].text;
      if (nativeSpacing || letterSpacing === 0) ctx.fillText(text, x, y);
      else drawSpacedText(ctx, text, x, y, letterSpacing, align);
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
      if (appearance.code) {
        const code = textVerticalMetrics(ctx, appearance.fontSize);
        ctx.beginPath();
        ctx.roundRect(left, y - code.ascent, width, code.ascent + code.descent, CODE_CORNER_RADIUS);
        ctx.fillStyle = RENDER_COLORS.codeBackground;
        ctx.fill();
      }
      ctx.fillStyle = resolve(appearance.color);
      const spacing = letterSpacing + (fragment.spacing ?? 0);
      if (nativeSpacing) ctx.letterSpacing = `${spacing}px`;
      if (nativeSpacing || spacing === 0) ctx.fillText(fragment.text, left, y);
      else drawSpacedText(ctx, fragment.text, left, y, spacing, "left");
      if (nativeSpacing) ctx.letterSpacing = `${letterSpacing}px`;
      if (appearance.underline) {
        ctx.beginPath();
        ctx.moveTo(left, y + 2);
        ctx.lineTo(left + width, y + 2);
        ctx.strokeStyle = resolve(appearance.color);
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
    ctx.fillStyle = resolve(appearance.color);
    ctx.textAlign = "left";
    if (nativeSpacing) ctx.letterSpacing = `${spacing}px`;
    if (nativeSpacing || spacing === 0) ctx.fillText(text, left, y);
    else drawSpacedText(ctx, text, left, y, spacing, "left");
  }
}
