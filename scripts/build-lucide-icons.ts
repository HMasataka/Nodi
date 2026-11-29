/**
 * lucide のアイコンを、編集画面と PNG が共用する形のデータ（src/document/icons/lucide.json）に変換する。
 * lucide を更新したら `node scripts/build-lucide-icons.ts` を実行して JSON を作り直す。
 *
 * 各アイコンの要素（path・circle・rect・line など）を、24×24 の座標の M / L / C / Z だけのパス文字列にまとめる。
 * すべての要素を線で描く（stroke）。`fill="currentColor"` の要素は、さらに塗る部分（fill）にも入れる（lucide の SVG と同じく線も引く）。
 */
import { fileURLToPath } from "node:url";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

type Attributes = Record<string, string>;
type Element = [tag: string, attributes: Attributes];
type Point = [number, number];

const root = fileURLToPath(new URL("..", import.meta.url));
const iconDirectory = `${root}node_modules/lucide/dist/esm/icons`;
const output = `${root}src/document/icons/lucide.json`;

function format(value: number): string {
  const rounded = Number(value.toFixed(3));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** SVG の楕円弧を3次ベジェ曲線の列（各要素は制御点2つと終点）に変換する（SVG 仕様 B.2.4）。 */
function arcToCubics(from: Point, rx: number, ry: number, rotationDegrees: number, largeArc: boolean, sweep: boolean, to: Point): Point[][] {
  if (rx === 0 || ry === 0) return [[from, to, to]];
  const phi = (rotationDegrees * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from[0] - to[0]) / 2;
  const dy = (from[1] - to[1]) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const factor = (largeArc === sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / denominator));
  const cx1 = (factor * rx * y1) / ry;
  const cy1 = (-factor * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (from[0] + to[0]) / 2;
  const cy = sin * cx1 + cos * cy1 + (from[1] + to[1]) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const start = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let delta = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const segments = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)));
  const step = delta / segments;
  const handle = (4 / 3) * Math.tan(step / 4);
  const point = (theta: number, scale = 1, offset = 0): Point => {
    const ex = rx * (Math.cos(theta) - offset * Math.sin(theta) * scale);
    const ey = ry * (Math.sin(theta) + offset * Math.cos(theta) * scale);
    return [cos * ex - sin * ey + cx, sin * ex + cos * ey + cy];
  };
  const curves: Point[][] = [];
  for (let index = 0; index < segments; index += 1) {
    const a = start + step * index;
    const b = a + step;
    const end = index === segments - 1 ? to : point(b);
    curves.push([point(a, handle, 1), point(b, -handle, 1), end]);
  }
  return curves;
}

/** SVG のパス文字列を、絶対座標の M / L / C / Z だけの文字列に直す。 */
function normalizePath(d: string): string {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
  const out: string[] = [];
  let index = 0;
  let command = "";
  let current: Point = [0, 0];
  let start: Point = [0, 0];
  let lastCubic: Point | null = null;
  let lastQuad: Point | null = null;
  const number = () => Number(tokens[index++]);
  const flag = () => {
    // 弧のフラグは区切りなしで続くことがある（例: "a1 1 0 011 1"）。
    const token = tokens[index];
    if (token.length > 1 && (token[0] === "0" || token[0] === "1")) {
      tokens[index] = token.slice(1);
      return token[0] === "1";
    }
    index += 1;
    return token === "1";
  };
  const cubic = (c1: Point, c2: Point, end: Point) => {
    out.push(`C${format(c1[0])} ${format(c1[1])} ${format(c2[0])} ${format(c2[1])} ${format(end[0])} ${format(end[1])}`);
    lastCubic = c2;
    current = end;
  };
  while (index < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[index])) command = tokens[index++];
    const relative = command === command.toLowerCase();
    const base: Point = relative ? current : [0, 0];
    const at = (x: number, y: number): Point => [base[0] + x, base[1] + y];
    const upper = command.toUpperCase();
    const previousCubic = lastCubic;
    const previousQuad = lastQuad;
    lastCubic = null;
    lastQuad = null;
    switch (upper) {
      case "M": {
        current = at(number(), number());
        start = current;
        out.push(`M${format(current[0])} ${format(current[1])}`);
        command = relative ? "l" : "L";
        break;
      }
      case "L": current = at(number(), number()); out.push(`L${format(current[0])} ${format(current[1])}`); break;
      case "H": current = [relative ? current[0] + number() : number(), current[1]]; out.push(`L${format(current[0])} ${format(current[1])}`); break;
      case "V": current = [current[0], relative ? current[1] + number() : number()]; out.push(`L${format(current[0])} ${format(current[1])}`); break;
      case "C": cubic(at(number(), number()), at(number(), number()), at(number(), number())); break;
      case "S": {
        const c1: Point = previousCubic ? [2 * current[0] - previousCubic[0], 2 * current[1] - previousCubic[1]] : current;
        cubic(c1, at(number(), number()), at(number(), number()));
        break;
      }
      case "Q":
      case "T": {
        const control: Point = upper === "Q" ? at(number(), number())
          : previousQuad ? [2 * current[0] - previousQuad[0], 2 * current[1] - previousQuad[1]] : current;
        const end = at(number(), number());
        const from = current;
        cubic([from[0] + (2 / 3) * (control[0] - from[0]), from[1] + (2 / 3) * (control[1] - from[1])],
          [end[0] + (2 / 3) * (control[0] - end[0]), end[1] + (2 / 3) * (control[1] - end[1])], end);
        lastQuad = control;
        break;
      }
      case "A": {
        const rx = number();
        const ry = number();
        const rotation = number();
        const largeArc = flag();
        const sweep = flag();
        const end = at(number(), number());
        for (const [c1, c2, to] of arcToCubics(current, rx, ry, rotation, largeArc, sweep, end)) cubic(c1, c2, to);
        lastCubic = null;
        break;
      }
      case "Z": out.push("Z"); current = start; break;
      default: return out.join("");
    }
  }
  return out.join("");
}

function attribute(attributes: Attributes, key: string): number {
  return Number(attributes[key] ?? 0);
}

function ellipseD(cx: number, cy: number, rx: number, ry: number): string {
  return normalizePath(`M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`);
}

function elementD([tag, attributes]: Element): string {
  switch (tag) {
    case "path": return normalizePath(attributes.d);
    case "circle": return ellipseD(attribute(attributes, "cx"), attribute(attributes, "cy"), attribute(attributes, "r"), attribute(attributes, "r"));
    case "ellipse": return ellipseD(attribute(attributes, "cx"), attribute(attributes, "cy"), attribute(attributes, "rx"), attribute(attributes, "ry"));
    case "line": return normalizePath(`M${attributes.x1} ${attributes.y1}L${attributes.x2} ${attributes.y2}`);
    case "polyline":
    case "polygon": {
      const values = attributes.points.trim().split(/[\s,]+/).map(Number);
      const points = values.flatMap((value, position) => position % 2 === 0 ? [`${value} ${values[position + 1]}`] : []);
      return normalizePath(`M${points.join("L")}${tag === "polygon" ? "Z" : ""}`);
    }
    case "rect": {
      const x = attribute(attributes, "x");
      const y = attribute(attributes, "y");
      const width = attribute(attributes, "width");
      const height = attribute(attributes, "height");
      // SVG では rx と ry の片方だけなら、もう片方も同じ値になる。
      const rx = Math.min(width / 2, Number(attributes.rx ?? attributes.ry ?? 0));
      const ry = Math.min(height / 2, Number(attributes.ry ?? attributes.rx ?? 0));
      if (rx === 0 || ry === 0) return normalizePath(`M${x} ${y}H${x + width}V${y + height}H${x}Z`);
      return normalizePath(`M${x + rx} ${y}H${x + width - rx}A${rx} ${ry} 0 0 1 ${x + width} ${y + ry}V${y + height - ry}`
        + `A${rx} ${ry} 0 0 1 ${x + width - rx} ${y + height}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + height - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`);
    }
    default: return "";
  }
}

const version = (JSON.parse(readFileSync(`${root}node_modules/lucide/package.json`, "utf8")) as { version: string }).version;
const icons: Record<string, [string] | [string, string]> = {};
const unknownTags = new Set<string>();
for (const file of readdirSync(iconDirectory).filter((name) => name.endsWith(".mjs")).sort()) {
  const module = (await import(`${iconDirectory}/${file}`)) as { default: Element[] };
  const stroke: string[] = [];
  const fill: string[] = [];
  for (const element of module.default) {
    const d = elementD(element);
    if (d === "") unknownTags.add(element[0]);
    else {
      stroke.push(d);
      if (element[1].fill === "currentColor") fill.push(d);
    }
  }
  icons[file.slice(0, -".mjs".length)] = fill.length > 0 ? [stroke.join(""), fill.join("")] : [stroke.join("")];
}
if (unknownTags.size > 0) {
  console.error(`変換できない要素があります: ${[...unknownTags].join(", ")}`);
  process.exit(1);
}
writeFileSync(output, `${JSON.stringify({ version, icons })}\n`);
console.log(`lucide ${version}: ${Object.keys(icons).length} 個のアイコンを書き出しました`);
