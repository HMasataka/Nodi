import { DEFAULT_IMAGE_FILTERS, type ImageFilters } from "@/document/types.ts";

const ORDER = ["brightness", "contrast", "saturate", "grayscale", "sepia", "hueRotate"] as const;

export function hasImageFilters(filters: ImageFilters): boolean {
  return ORDER.some((key) => filters[key] !== DEFAULT_IMAGE_FILTERS[key]);
}

export function cssImageFilter(filters: ImageFilters): string {
  return ORDER.filter((key) => filters[key] !== DEFAULT_IMAGE_FILTERS[key]).map((key) =>
    key === "hueRotate" ? `hue-rotate(${filters[key]}deg)` : `${key}(${filters[key]})`).join(" ") || "none";
}

function clamp(value: number): number {
  return Math.max(0, Math.min(255, value));
}

function matrix(rgb: number[], coefficients: number[], bias: number): number[] {
  return [0, 1, 2].map((row) => clamp(rgb[0] * coefficients[row * 3] + rgb[1] * coefficients[row * 3 + 1] + rgb[2] * coefficients[row * 3 + 2] + bias));
}

function mix(identity: number[], target: number[], amount: number): number[] {
  return identity.map((value, index) => value * (1 - amount) + target[index] * amount);
}

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const GRAYSCALE = [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722];
const SEPIA = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];

/** RGB に掛ける3行3列の係数と、足す値（0〜255）。 */
export interface ColorMatrix { coefficients: number[]; bias: number }

/** 色調整を、掛ける順の行列にする。1つ掛けるごとに 0〜255 に収める。PNG は画素に、SVG はフィルターに使う。 */
export function imageFilterMatrices(filters: ImageFilters): ColorMatrix[] {
  const scaled = (factor: number, bias: number): ColorMatrix => ({ coefficients: IDENTITY.map((value) => value * factor), bias });
  const s = filters.saturate;
  const angle = filters.hueRotate * Math.PI / 180;
  const c = Math.cos(angle);
  const n = Math.sin(angle);
  const matrices: Record<typeof ORDER[number], ColorMatrix> = {
    brightness: scaled(filters.brightness, 0),
    contrast: scaled(filters.contrast, 127.5 * (1 - filters.contrast)),
    saturate: { bias: 0, coefficients: [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
      0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
      0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s] },
    grayscale: { bias: 0, coefficients: mix(IDENTITY, GRAYSCALE, filters.grayscale) },
    sepia: { bias: 0, coefficients: mix(IDENTITY, SEPIA, filters.sepia) },
    hueRotate: { bias: 0, coefficients: [0.213 + 0.787 * c - 0.213 * n, 0.715 - 0.715 * c - 0.715 * n, 0.072 - 0.072 * c + 0.928 * n,
      0.213 - 0.213 * c + 0.143 * n, 0.715 + 0.285 * c + 0.14 * n, 0.072 - 0.072 * c - 0.283 * n,
      0.213 - 0.213 * c - 0.787 * n, 0.715 - 0.715 * c + 0.715 * n, 0.072 + 0.928 * c + 0.072 * n] },
  };
  return ORDER.filter((key) => filters[key] !== DEFAULT_IMAGE_FILTERS[key]).map((key) => matrices[key]);
}

export function filterPixels(input: Uint8ClampedArray, filters: ImageFilters): Uint8ClampedArray {
  const matrices = imageFilterMatrices(filters);
  if (matrices.length === 0) return new Uint8ClampedArray(input);
  const output = new Uint8ClampedArray(input.length);
  for (let index = 0; index < input.length; index += 4) {
    const alpha = input[index + 3];
    const rgb = alpha === 0 ? [0, 0, 0]
      : matrices.reduce((color, { coefficients, bias }) => matrix(color, coefficients, bias), [input[index], input[index + 1], input[index + 2]]);
    output[index] = rgb[0];
    output[index + 1] = rgb[1];
    output[index + 2] = rgb[2];
    output[index + 3] = alpha;
  }
  return output;
}
