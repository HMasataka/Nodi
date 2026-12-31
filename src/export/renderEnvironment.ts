import type { EmbeddedFont } from "@/document/types.ts";
import { loadEmbeddedFonts } from "@/rendering/fontLoader.ts";
import { Result } from "@praha/byethrow";

export interface RenderEnvironment {
  createCanvas(): HTMLCanvasElement;
  loadImage(source: string): Promise<HTMLImageElement>;
  /** 描いている途中のキャンバスの下に、あとで重なるキャンバス。下にあるものほど前に並べる。背景ぼかしが写す。 */
  beneath?: readonly HTMLCanvasElement[];
  /** 背景ぼかしを描くたびに、ぼかした画像を渡す。大きさは要素の枠と同じ。 */
  onBackdrop?(blurred: HTMLCanvasElement): void;
  /** 埋め込んだフォントを読み込み終わるまで待つ。省略時は待たない。 */
  loadFonts?(fonts: readonly EmbeddedFont[]): Promise<Result.Result<void, Error>>;
}

/** ブラウザで描くときの環境。 */
export const browserEnvironment: RenderEnvironment = {
  createCanvas: () => document.createElement("canvas"),
  loadImage: async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    return image;
  },
  loadFonts: loadEmbeddedFonts,
};
