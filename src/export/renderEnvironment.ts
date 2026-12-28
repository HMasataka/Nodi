import type { EmbeddedFont } from "@/document/types.ts";
import { loadEmbeddedFonts } from "@/rendering/fontLoader.ts";
import { Result } from "@praha/byethrow";

export interface PngRenderEnvironment {
  createCanvas(): HTMLCanvasElement;
  loadImage(source: string): Promise<HTMLImageElement>;
  /** 埋め込んだフォントを読み込み終わるまで待つ。省略時は待たない。 */
  loadFonts?(fonts: readonly EmbeddedFont[]): Promise<Result.Result<void, Error>>;
}

/** ブラウザで描くときの環境。 */
export const browserEnvironment: PngRenderEnvironment = {
  createCanvas: () => document.createElement("canvas"),
  loadImage: async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    return image;
  },
  loadFonts: loadEmbeddedFonts,
};
