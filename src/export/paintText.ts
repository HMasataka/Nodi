import { RENDER_COLORS } from "@/rendering/colors.ts";
import { canvasFont, CODE_CORNER_RADIUS, layoutTextLines, textFragmentStyle, textVerticalMetrics } from "@/rendering/textLayout.ts";
import type { Color, TextNode } from "@/document/types.ts";
import { graphemeSegments, TEXT_PADDING } from "@/document/textLayout.ts";

/** 行を揃える基準の位置。 */
function alignmentX({ width, style }: TextNode): number {
  switch (style.textAlign) {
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

/** テキストを、編集画面と同じ折り返しと装飾で描く。はみ出した分は切る。 */
export function paintText(ctx: CanvasRenderingContext2D, node: TextNode, resolve: (color: Color) => string) {
  ctx.beginPath();
  ctx.rect(0, 0, node.width, node.height);
  ctx.clip();
  const { lines, nativeSpacing, letterSpacing } = layoutTextLines(ctx, node);
  ctx.textAlign = node.style.textAlign;
  ctx.textBaseline = "alphabetic";
  const baseFont = ctx.font;
  const x = alignmentX(node);
  const lineHeight = node.style.fontSize * node.style.lineHeight;
  const { ascent, descent } = textVerticalMetrics(ctx, node.style.fontSize);
  // 編集画面と同じ余白と行高の行ボックスに文字を置く。
  const baseline = TEXT_PADDING + (lineHeight - ascent - descent) / 2 + ascent;
  lines.forEach((line, index) => {
    const y = baseline + index * lineHeight;
    // 前の行の装飾で変えた書式を戻す。
    ctx.font = baseFont;
    ctx.fillStyle = resolve(node.style.color);
    ctx.textAlign = node.style.textAlign;
    if (line.fragments.length === 0) { ctx.fillText("", x, y); return; }
    if (line.fragments.length === 1 && !line.fragments[0].mark) {
      const text = line.fragments[0].text;
      if (nativeSpacing || letterSpacing === 0) ctx.fillText(text, x, y);
      else drawSpacedText(ctx, text, x, y, letterSpacing, node.style.textAlign);
      return;
    }
    let left = alignedLeft(node.style.textAlign, x, line.width);
    for (const fragment of line.fragments) {
      const appearance = textFragmentStyle(node, fragment.mark);
      ctx.font = canvasFont(appearance, node.style.fontSize);
      ctx.textAlign = "left";
      if (appearance.code) {
        const code = textVerticalMetrics(ctx, node.style.fontSize);
        ctx.beginPath();
        ctx.roundRect(left, y - code.ascent, fragment.width, code.ascent + code.descent, CODE_CORNER_RADIUS);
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
}
