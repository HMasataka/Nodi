import type { BuiltinFontFamily, TextStyle } from "@/document/types.ts";
import { embeddedFontCssName, isBuiltinFontFamily } from "@/document/fonts.ts";

const FONT_STACKS: Record<BuiltinFontFamily, string> = {
  default: '"Avenir Next", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif',
  system: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  monospace: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace',
};

/**
 * 書体を CSS・Canvas のフォント指定にする。埋め込んだフォントは登録した名前を先頭にし、
 * 読み込みが終わるまでや、そのフォントにない文字は組み込みの既定の書体で描く。
 */
export function resolvedTextFont(style: Pick<TextStyle, "fontFamily" | "fontWeight">) {
  return {
    fontFamily: isBuiltinFontFamily(style.fontFamily) ? FONT_STACKS[style.fontFamily] : `"${embeddedFontCssName(style.fontFamily)}", ${FONT_STACKS.default}`,
    fontWeight: style.fontWeight,
  };
}
