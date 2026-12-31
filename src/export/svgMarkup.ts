import { parseHexColor } from "@/rendering/shadowPixels.ts";

type Attributes = Readonly<Record<string, string | number | undefined>>;

// XML に書けない制御文字は、参照の形でも書けないので落とす。
// oxlint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

export function escapeXml(text: string): string {
  return text.replace(FORBIDDEN, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** `children` は組み立て済みの SVG。本文を入れるときは、先に `escapeXml` を通す。 */
export function svgElement(name: string, attributes: Attributes, children = ""): string {
  const written = Object.entries(attributes).map(([key, value]) =>
    value === undefined ? "" : ` ${key}="${typeof value === "number" ? Number(value.toFixed(4)) : escapeXml(value)}"`).join("");
  return children === "" ? `<${name}${written}/>` : `<${name}${written}>${children}</${name}>`;
}

/** 塗りか線の色。8桁の色を読めないツールがあるので、透明度を分けて書く。 */
export function paintAttributes(name: "fill" | "stroke", paint: string): Attributes {
  if (!paint.startsWith("#") || paint.length !== 9) return { [name]: paint };
  return { [name]: paint.slice(0, 7), [`${name}-opacity`]: parseHexColor(paint).alpha };
}

/** グラデーション・切り抜き・画像など、ID で参照する定義。同じ内容は1つにまとめる。 */
export interface SvgDefinitions {
  /** `build` に ID を渡して定義を作り、その ID を返す。 */
  define(build: (id: string) => string): string;
  uniqueId(): string;
  markup(): string;
}

/** `prefix` は、書き出した SVG を同じページに並べても ID が重ならないように付ける。 */
export function createDefinitions(prefix: string): SvgDefinitions {
  const ids = new Map<string, string>();
  let count = 0;
  const uniqueId = () => `${prefix}-${++count}`;
  return {
    uniqueId,
    define: (build) => {
      const key = build("");
      const id = ids.get(key) ?? uniqueId();
      ids.set(key, id);
      return id;
    },
    markup: () => [...ids].map(([key, id]) => key.replace(' id=""', ` id="${id}"`)).join(""),
  };
}

/** Canvas のグラデーションの代わりに、SVG の定義を作る。Canvas と同じ計算で位置を決めるために使う。 */
export interface RecordedGradient { addColorStop(offset: number, color: string): void; reference(definitions: SvgDefinitions): string }

function recordGradient(name: string, attributes: Attributes): RecordedGradient {
  const stops: string[] = [];
  return {
    addColorStop: (offset, color) => {
      const { fill, "fill-opacity": opacity } = paintAttributes("fill", color);
      stops.push(svgElement("stop", { offset, "stop-color": fill, "stop-opacity": opacity }));
    },
    reference: (definitions) => `url(#${definitions.define((id) => svgElement(name, { id, gradientUnits: "userSpaceOnUse", ...attributes }, stops.join("")))})`,
  };
}

export const gradientRecorder = {
  createLinearGradient: (x1: number, y1: number, x2: number, y2: number) => recordGradient("linearGradient", { x1, y1, x2, y2 }),
  createRadialGradient: (_x: number, _y: number, _radius: number, cx: number, cy: number, r: number) => recordGradient("radialGradient", { cx, cy, r }),
};
