/**
 * PNG 書き出しで影を描くための、不透明度（アルファ）の配列の処理。編集画面の SVG フィルター
 * （feMorphology・feOffset・feGaussianBlur・feComposite）と同じ順・同じ意味で計算する。
 * 配列の値は 0〜1、幅 `width`・高さ `height` の行優先。
 */

/** RGBA の画素からアルファだけを取り出す。 */
export function alphaChannel(pixels: Uint8ClampedArray): Float32Array {
  const alpha = new Float32Array(pixels.length / 4);
  for (let index = 0; index < alpha.length; index += 1) alpha[index] = pixels[index * 4 + 3] / 255;
  return alpha;
}

/** アルファが 0 でない範囲。すべて透明なら null。 */
export function opaqueBounds(alpha: Float32Array, width: number, height: number): { left: number; top: number; right: number; bottom: number } | null {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    if (alpha[y * width + x] === 0) continue;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  return right < 0 ? null : { left, top, right: right + 1, bottom: bottom + 1 };
}

// 1 方向の最大値（膨張）か最小値（収縮）。範囲外は `outside` として扱う。
function morphAxis(source: Float32Array, width: number, height: number, radius: number, horizontal: boolean, dilate: boolean, outside: number): Float32Array {
  const result = new Float32Array(source.length);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    let value = dilate ? 0 : 1;
    for (let offset = -radius; offset <= radius; offset += 1) {
      const sx = horizontal ? x + offset : x;
      const sy = horizontal ? y : y + offset;
      const sample = sx < 0 || sy < 0 || sx >= width || sy >= height ? outside : source[sy * width + sx];
      if (dilate ? sample > value : sample < value) value = sample;
    }
    result[y * width + x] = value;
  }
  return result;
}

/**
 * 正の `amount` で広げ、負で縮める。SVG の feMorphology と同じく、(2r+1) の正方形の範囲の最大・最小を取る。
 * `outside` は配列の外の値（外側の影は 0、内側の影の反転したアルファは 1）。
 */
export function spreadAlpha(alpha: Float32Array, width: number, height: number, amount: number, outside = 0): Float32Array {
  const radius = Math.round(Math.abs(amount));
  if (radius === 0) return alpha;
  const dilate = amount > 0;
  return morphAxis(morphAxis(alpha, width, height, radius, true, dilate, outside), width, height, radius, false, dilate, outside);
}

// 1 方向の幅 `size` の箱型の平均。偶数幅の窓は中心から半画素ずれるので、`shift` を 1 にすると逆側へ半画素ずれる。累積和で半径によらず O(n)。
function boxAxis(source: Float32Array, width: number, height: number, size: number, shift: number, horizontal: boolean, outside: number): Float32Array {
  const result = new Float32Array(source.length);
  const length = horizontal ? width : height;
  const lines = horizontal ? height : width;
  const before = Math.floor((size - 1) / 2) + shift;
  const after = size - 1 - before;
  const line = new Float64Array(length + size + 1);
  for (let lineIndex = 0; lineIndex < lines; lineIndex += 1) {
    const at = (position: number) => horizontal ? lineIndex * width + position : position * width + lineIndex;
    // 外側も含めた累積和。line[k] は位置 -before-1 から k-before-2 までの和。
    let sum = 0;
    line[0] = 0;
    for (let k = 0; k < length + size; k += 1) {
      const position = k - before;
      sum += position < 0 || position >= length ? outside : source[at(position)];
      line[k + 1] = sum;
    }
    for (let position = 0; position < length; position += 1) {
      result[at(position)] = (line[position + before + after + 1] - line[position]) / size;
    }
  }
  return result;
}

/**
 * 標準偏差 `sigma` のぼかし。SVG の feGaussianBlur と同じく、箱型の平均を 3 回重ねてガウスぼかしに近づける
 * （Filter Effects の仕様の近似と同じ幅）。配列の外は `outside` として扱う。
 */
export function blurAlpha(alpha: Float32Array, width: number, height: number, sigma: number, outside = 0): Float32Array {
  if (sigma <= 0) return alpha;
  const size = Math.max(1, Math.floor(sigma * 3 * Math.sqrt(2 * Math.PI) / 4 + 0.5));
  let result = alpha;
  for (const horizontal of [true, false]) {
    if (size % 2 === 1) {
      for (let pass = 0; pass < 3; pass += 1) result = boxAxis(result, width, height, size, 0, horizontal, outside);
    } else {
      result = boxAxis(result, width, height, size, 0, horizontal, outside);
      result = boxAxis(result, width, height, size, 1, horizontal, outside);
      result = boxAxis(result, width, height, size + 1, 0, horizontal, outside);
    }
  }
  return result;
}

/** (dx, dy) だけずらす。整数でない量は線形補間する。配列の外から入ってくる値は `outside`。 */
export function offsetAlpha(alpha: Float32Array, width: number, height: number, dx: number, dy: number, outside = 0): Float32Array {
  if (dx === 0 && dy === 0) return alpha;
  const result = new Float32Array(alpha.length);
  const sample = (x: number, y: number) => x < 0 || y < 0 || x >= width || y >= height ? outside : alpha[y * width + x];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const sx = x - dx;
    const sy = y - dy;
    const x0 = Math.floor(sx);
    const y0 = Math.floor(sy);
    const fx = sx - x0;
    const fy = sy - y0;
    const top = sample(x0, y0) * (1 - fx) + sample(x0 + 1, y0) * fx;
    const bottom = sample(x0, y0 + 1) * (1 - fx) + sample(x0 + 1, y0 + 1) * fx;
    result[y * width + x] = top * (1 - fy) + bottom * fy;
  }
  return result;
}

/** 外側の影の形。広げてからぼかす（ずらすのは描くときに行う）。 */
export function outerShadowAlpha(alpha: Float32Array, width: number, height: number, blurSigma: number, spread: number): Float32Array {
  return blurAlpha(spreadAlpha(alpha, width, height, spread), width, height, blurSigma);
}

/**
 * 内側の影の形。アルファを反転して（形の外が 1）、広げ・ずらし・ぼかしてから、元の形の中だけに切り抜く。
 * 正の `spread` は影を内側へ広げる（形を縮めるのと同じ）。
 */
export function innerShadowAlpha(alpha: Float32Array, width: number, height: number, dx: number, dy: number, blurSigma: number, spread: number): Float32Array {
  const inverted = new Float32Array(alpha.length);
  for (let index = 0; index < alpha.length; index += 1) inverted[index] = 1 - alpha[index];
  const shaped = blurAlpha(offsetAlpha(spreadAlpha(inverted, width, height, spread, 1), width, height, dx, dy, 1), width, height, blurSigma, 1);
  for (let index = 0; index < shaped.length; index += 1) shaped[index] *= alpha[index];
  return shaped;
}

/** #RRGGBB・#RRGGBBAA を 0〜255 の RGB と 0〜1 の不透明度にする。 */
export function parseHexColor(hex: string): { red: number; green: number; blue: number; alpha: number } {
  const value = hex.slice(1);
  const channel = (start: number) => Number.parseInt(value.slice(start, start + 2), 16);
  return { red: channel(0), green: channel(2), blue: channel(4), alpha: value.length === 8 ? channel(6) / 255 : 1 };
}

/** アルファの配列を、色で塗った RGBA の画素にする。 */
export function tintAlpha(alpha: Float32Array, hex: string): Uint8ClampedArray<ArrayBuffer> {
  const { red, green, blue, alpha: opacity } = parseHexColor(hex);
  const pixels = new Uint8ClampedArray(alpha.length * 4);
  for (let index = 0; index < alpha.length; index += 1) {
    pixels[index * 4] = red;
    pixels[index * 4 + 1] = green;
    pixels[index * 4 + 2] = blue;
    pixels[index * 4 + 3] = Math.round(alpha[index] * opacity * 255);
  }
  return pixels;
}
