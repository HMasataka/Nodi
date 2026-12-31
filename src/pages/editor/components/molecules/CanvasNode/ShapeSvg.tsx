import { iconShape } from "@/document/iconLibrary.ts";
import { STROKE_MITER_LIMIT } from "@/document/stroke.ts";
import type { Border, Color, IconNode } from "@/document/types";
import { borderPaths, pathToString, type ResolvedFill, type ResolvedLinearFill, type ResolvedRadialFill, type ShapePaths } from "@/document/shapePath.ts";

function fillAttribute(fill: ResolvedFill, gradientId: string): string {
  if (fill === null) return "none";
  if (typeof fill !== "string" && fill.type === "pattern") return fill.background ?? "none";
  return typeof fill === "string" ? fill : `url(#${gradientId})`;
}

/** グラデーションの定義。範囲は、幅 `width`・高さ `height` の要素の枠。 */
export function GradientDefinition({ gradient, id, width, height }: { gradient: ResolvedLinearFill | ResolvedRadialFill; id: string; width: number; height: number }) {
  const stops = gradient.stops.map((stop, index) =>
    <stop key={index} offset={stop.position} stopColor={stop.color} />);
  return <defs>{gradient.type === "linear"
    ? <linearGradient id={id} x1={gradient.start.x * width} y1={gradient.start.y * height} x2={gradient.end.x * width} y2={gradient.end.y * height} gradientUnits="userSpaceOnUse">{stops}</linearGradient>
    : <radialGradient id={id} cx={gradient.center.x * width} cy={gradient.center.y * height}
      r={gradient.radius * Math.min(width, height)} gradientUnits="userSpaceOnUse">{stops}</radialGradient>}
  </defs>;
}

/** 塗りと線を描く SVG。`gradientId` はグラデーションと模様の切り抜きの定義に付ける、画面の中で重ならない ID。 */
export function ShapeSvg({ shape, gradientId, width, height }: { shape: ShapePaths; gradientId: string; width: number; height: number }) {
  const fill = shape.fillColor;
  const pattern = fill && typeof fill !== "string" && fill.type === "pattern" ? fill : null;
  const gradient = fill && typeof fill !== "string" && fill.type !== "pattern" ? fill : null;
  return (
    <svg className="canvas-shape" aria-hidden="true">
      {gradient && <GradientDefinition gradient={gradient} id={gradientId} width={width} height={height} />}
      <path d={pathToString(shape.fill)} fill={fillAttribute(fill, gradientId)} fillRule={shape.fillRule} />
      {pattern && <>
        <defs><clipPath id={gradientId}><path d={pathToString(shape.fill)} clipRule={shape.fillRule} /></clipPath></defs>
        <path d={pathToString(pattern.lines)} clipPath={`url(#${gradientId})`} fill="none" stroke={pattern.color} strokeWidth={pattern.width}
          strokeLinecap={pattern.dash ? "round" : undefined} strokeDasharray={pattern.dash?.join(" ")} />
      </>}
      {shape.stroke && <path d={pathToString(shape.stroke)} fill="none" stroke={shape.strokeColor} strokeWidth={shape.strokeWidth}
        strokeLinecap={shape.strokeCap} strokeLinejoin={shape.strokeJoin} strokeMiterlimit={STROKE_MITER_LIMIT} strokeDasharray={shape.strokeDash?.join(" ")} />}
    </svg>
  );
}

/** 辺ごとの線を描く SVG。 */
export function BorderSvg({ width, height, border, resolve }: { width: number; height: number; border: Border; resolve: (color: Color) => string }) {
  const paths = borderPaths(width, height, border, resolve);
  return paths.length > 0 && <svg className="canvas-shape canvas-border" aria-hidden="true">
    {paths.map((edge) => <path key={edge.side} d={pathToString(edge.commands)} fill={edge.color} />)}
  </svg>;
}

// アイコンは線の端と角を丸めて描く（lucide の SVG と同じ）。塗る部分は線のあとに重ねる。
export function IconSvg({ node, resolve }: { node: IconNode; resolve: (color: Color) => string }) {
  const shape = iconShape(node);
  if (!shape) return null;
  const color = resolve(node.style.color);
  return <svg className="canvas-shape" aria-hidden="true">
    <path d={pathToString(shape.stroke)} fill="none" stroke={color} strokeWidth={shape.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    {shape.fill.length > 0 && <path d={pathToString(shape.fill)} fill={color} />}
  </svg>;
}
