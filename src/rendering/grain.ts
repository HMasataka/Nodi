import type { Grain } from "@/document/types.ts";

/** 繰り返す1枚の大きさ（要素の座標）。 */
export const GRAIN_TILE_SIZE = 256;
/** 1枚を描く画素の、要素の座標に対する倍率。拡大した画面や2倍の書き出しでも粗く見えないようにする。 */
export const GRAIN_TILE_SCALE = 2;
const PIXELS = GRAIN_TILE_SIZE * GRAIN_TILE_SCALE;
/** 覚えておく設定の数。古いものから捨てる。 */
const CACHE_LIMIT = 16;

/** 暗い粒と明るい粒のどちらを描くか。片方だけの画像は、形に切り抜く型として使う。 */
export type GrainTone = "both" | "dark" | "light";

function remember<T>(create: (grain: Grain, tone: GrainTone) => T): (grain: Grain, tone: GrainTone) => T {
  const cache = new Map<string, T>();
  return (grain, tone) => {
    const key = `${grain.size}/${grain.amount}/${tone}`;
    const found = cache.get(key);
    if (found !== undefined) return found;
    const created = create(grain, tone);
    if (cache.size >= CACHE_LIMIT) cache.delete([...cache.keys()][0]);
    cache.set(key, created);
    return created;
  };
}

/** 升目の位置だけから決まる、-1〜1 の値。いつ描いても同じ模様になる。 */
function cellValue(column: number, row: number): number {
  let hash = Math.imul(column + 1, 0x9E3779B1) ^ Math.imul(row + 1, 0x85EBCA77);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2C1B3C6D);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297A2D39);
  return ((hash ^ (hash >>> 15)) >>> 0) / 0xFFFFFFFF * 2 - 1;
}

/** 粒の画像の RGBA。端がつながるよう、升目の数を整数にして折り返す。 @internal */
export const grainPixels = remember(({ size, amount }, tone): Uint8ClampedArray<ArrayBuffer> => {
  const cells = Math.max(1, Math.round(GRAIN_TILE_SIZE / size));
  const cellPixels = PIXELS / cells;
  const values = Float32Array.from({ length: cells * cells }, (_, index) => cellValue(index % cells, Math.floor(index / cells)));
  const at = (column: number, row: number) => values[((row + cells) % cells) * cells + (column + cells) % cells];
  const pixels = new Uint8ClampedArray(PIXELS * PIXELS * 4);
  for (let y = 0; y < PIXELS; y++) {
    const v = (y + 0.5) / cellPixels - 0.5;
    const row = Math.floor(v);
    const down = v - row;
    for (let x = 0; x < PIXELS; x++) {
      const u = (x + 0.5) / cellPixels - 0.5;
      const column = Math.floor(u);
      const right = u - column;
      const value = (at(column, row) * (1 - right) + at(column + 1, row) * right) * (1 - down)
        + (at(column, row + 1) * (1 - right) + at(column + 1, row + 1) * right) * down;
      const light = value > 0;
      if (tone !== "both" && light !== (tone === "light")) continue;
      const offset = (y * PIXELS + x) * 4;
      if (light) pixels.fill(255, offset, offset + 3);
      pixels[offset + 3] = Math.abs(value) * amount * 255;
    }
  }
  return pixels;
});

/** `canvas` を粒の画像1枚にする。描けない環境では false。 */
export function drawGrainTile(canvas: HTMLCanvasElement, grain: Grain, tone: GrainTone): boolean {
  canvas.width = PIXELS;
  canvas.height = PIXELS;
  const context = canvas.getContext("2d");
  if (!context) return false;
  const image = context.createImageData(PIXELS, PIXELS);
  image.data.set(grainPixels(grain, tone));
  context.putImageData(image, 0, 0);
  return true;
}

/** 編集画面で使う、粒の画像の URL。描けない環境では空。 */
export const grainImageUrl = remember((grain, tone): string => {
  if (typeof document === "undefined") return "";
  const canvas = document.createElement("canvas");
  return drawGrainTile(canvas, grain, tone) ? canvas.toDataURL() : "";
});
