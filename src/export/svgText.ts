import { fontFeatureSettings } from "@/rendering/fontFeatures.ts";
import { paintText } from "@/export/paintText.ts";
import type { Color, TextNode } from "@/document/types.ts";
import { escapeXml, gradientRecorder, paintAttributes, type RecordedGradient, type SvgDefinitions, svgElement } from "@/export/svgMarkup.ts";

type Paint = string | RecordedGradient;
type Shape = (attributes: Record<string, string | number | undefined>) => string;

/**
 * テキストを SVG の文字にする。PNG に描く `paintText` の命令を記録して作るので、折り返し・字間・ルビ・縦書きの位置は PNG と同じになる。
 * 計測は `ctx` で行い、使った書体の指定を `families` に足す。
 */
export function textSvg(ctx: CanvasRenderingContext2D, node: TextNode, resolve: (color: Color) => string, definitions: SvgDefinitions, families: Set<string>): string {
  const elements: string[] = [];
  const stack: { transform: string }[] = [];
  let transform = "";
  let shape: Shape = () => "";
  let line = "";
  let clipPath: string | undefined;
  const state = { font: "", letterSpacing: "0px", textAlign: "left", fillStyle: "" as Paint, strokeStyle: "" as Paint, lineWidth: 1, lineJoin: "miter" };
  const paint = (name: "fill" | "stroke", value: Paint) => paintAttributes(name, typeof value === "string" ? value : value.reference(definitions));
  const stroke = () => ({ fill: "none", ...paint("stroke", state.strokeStyle), "stroke-width": state.lineWidth, "stroke-linejoin": state.lineJoin });

  function write(text: string, x: number, y: number, attributes: Record<string, string | number | undefined>) {
    if (text === "") return;
    // 幅は Canvas で測り、左端の位置にして書く。字間の数え方が違う描画エンジンでも、行の始まりがそろう。
    const width = state.textAlign === "left" ? 0 : ctx.measureText(text).width;
    const [, weight, size, family] = /^(\S+) (\S+?)px (.+)$/.exec(state.font) ?? [];
    if (family) families.add(family);
    elements.push(svgElement("text", {
      x: x - (state.textAlign === "center" ? width / 2 : width), y, transform: transform || undefined,
      "font-family": family, "font-size": size, "font-weight": weight,
      "letter-spacing": Number.parseFloat(state.letterSpacing) === 0 ? undefined : state.letterSpacing,
      "xml:space": "preserve", ...attributes,
    }, escapeXml(text.replace(/[\t\n\r]/g, " "))));
  }

  const commands: Record<string, unknown> = {
    ...gradientRecorder,
    save: () => { stack.push({ transform }); },
    restore: () => { transform = stack.pop()?.transform ?? ""; },
    translate: (x: number, y: number) => { transform = `${transform} translate(${x} ${y})`.trim(); },
    rotate: (angle: number) => { transform = `${transform} rotate(${angle * 180 / Math.PI})`.trim(); },
    beginPath: () => { line = ""; },
    rect: (x: number, y: number, width: number, height: number) => { shape = (attributes) => svgElement("rect", { x, y, width, height, ...attributes }); },
    roundRect: (x: number, y: number, width: number, height: number, rx: number) => { shape = (attributes) => svgElement("rect", { x, y, width, height, rx, ...attributes }); },
    moveTo: (x: number, y: number) => { line = `M ${x} ${y}`; },
    lineTo: (x: number, y: number) => { line += ` L ${x} ${y}`; const d = line; shape = (attributes) => svgElement("path", { d, ...attributes }); },
    clip: () => { const area = shape; clipPath = `url(#${definitions.define((id) => svgElement("clipPath", { id }, area({})))})`; },
    fill: () => { elements.push(shape(paint("fill", state.fillStyle))); },
    stroke: () => { elements.push(shape(stroke())); },
    fillRect: (x: number, y: number, width: number, height: number) => { elements.push(svgElement("rect", { x, y, width, height, ...paint("fill", state.fillStyle) })); },
    fillText: (text: string, x: number, y: number) => write(text, x, y, paint("fill", state.fillStyle)),
    strokeText: (text: string, x: number, y: number) => write(text, x, y, stroke()),
  };
  const recorder = new Proxy(ctx, {
    get: (target, name) => {
      if (name in commands) return commands[name as string];
      const value: unknown = Reflect.get(target, name);
      return typeof value === "function" ? value.bind(target) : value;
    },
    set: (target, name, value) => {
      if (name in state) Object.assign(state, { [name]: value });
      // 計測に効くものだけを、計測する Canvas にも渡す。
      return name === "font" || name === "letterSpacing" ? Reflect.set(target, name, value) : true;
    },
  });
  paintText(recorder, node, resolve);
  const features = fontFeatureSettings(node);
  return svgElement("g", { "clip-path": clipPath, style: features && `font-feature-settings: ${features}` }, elements.join(""));
}
