import { iconShape } from "@/document/iconLibrary.ts";
import { STROKE_MITER_LIMIT } from "@/document/stroke.ts";
import { borderClip, borderPaths } from "@/document/borderPath.ts";
import type { BoxStyle, Color, IconNode } from "@/document/types";
import { commandBounds, type PathCommand, pathToString, type ResolvedConicFill, type ResolvedFill, type ResolvedLinearFill, type ResolvedRadialFill, type ShapePaths } from "@/document/shapePath.ts";

function fillAttribute(fill: ResolvedFill, gradientId: string): string {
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

/** 円錐グラデーションの塗り。SVG にはないので、CSS で描いて図形の形で切り抜く。形が枠からはみ出しても塗れるよう、枠の3倍の広さに描く。 */
function ConicPaint({ shape, fill, id, width, height }: { shape: ShapePaths; fill: ResolvedConicFill; id: string; width: number; height: number }) {
  const center = `${(fill.center.x + 1) * width}px ${(fill.center.y + 1) * height}px`;
  const stops = fill.stops.map(({ position, color }) => `${color} ${position * 100}%`).join(", ");
  return <>
    <defs><clipPath id={id}><path d={pathToString(shape.fill)} clipRule={shape.fillRule} /></clipPath></defs>
    <g clipPath={`url(#${id})`}>
      <foreignObject x={-width} y={-height} width={width * 3} height={height * 3}>
        <div style={{ height: "100%", background: `conic-gradient(from ${fill.angle}deg at ${center}, ${stops})` }} />
      </foreignObject>
    </g>
  </>;
}

/** 塗りの1つを描く。`id` はグラデーションと模様の切り抜きの定義に付ける。 */
function PaintSvg({ shape, fill, id, width, height }: { shape: ShapePaths; fill: ResolvedFill; id: string; width: number; height: number }) {
  if (typeof fill !== "string" && fill.type === "conic") return <ConicPaint shape={shape} fill={fill} id={id} width={width} height={height} />;
  const pattern = typeof fill !== "string" && fill.type === "pattern" ? fill : null;
  const gradient = typeof fill !== "string" && fill.type !== "pattern" ? fill : null;
  return <>
    {gradient && <GradientDefinition gradient={gradient} id={id} width={width} height={height} />}
    <path d={pathToString(shape.fill)} fill={fillAttribute(fill, id)} fillRule={shape.fillRule} />
    {pattern && <>
      <defs><clipPath id={id}><path d={pathToString(shape.fill)} clipRule={shape.fillRule} /></clipPath></defs>
      <path d={pathToString(pattern.lines)} clipPath={`url(#${id})`} fill="none" stroke={pattern.color} strokeWidth={pattern.width}
        strokeLinecap={pattern.dash ? "round" : undefined} strokeDasharray={pattern.dash?.join(" ")} />
    </>}
  </>;
}

/** 塗りと線を描く SVG。`gradientId` は、画面の中で重ならない ID。塗りを重ねるときは、2つ目から番号を付ける。 */
/** 塗りの形の内側か外側の線だけを残す切り抜き。外側は、形を黒く抜いたマスクで残す。 */
function StrokeSide({ shape, path, id }: { shape: ShapePaths; path: PathCommand[]; id: string }) {
  const outline = pathToString(shape.fill);
  if (shape.strokeSide === "inside") return <clipPath id={id}><path d={outline} clipRule={shape.fillRule} /></clipPath>;
  const { left, top, right, bottom } = commandBounds(path);
  // 尖った角は、線の太さの半分の STROKE_MITER_LIMIT 倍まで外へ伸びる。
  const reach = shape.strokeWidth * STROKE_MITER_LIMIT / 2;
  const area = { x: left - reach, y: top - reach, width: right - left + reach * 2, height: bottom - top + reach * 2 };
  return <mask id={id} maskUnits="userSpaceOnUse" {...area}><rect {...area} fill="white" /><path d={outline} fill="black" fillRule={shape.fillRule} /></mask>;
}

export function ShapeSvg({ shape, gradientId, width, height }: { shape: ShapePaths; gradientId: string; width: number; height: number }) {
  const strokeId = `${gradientId}-stroke`;
  const sideId = `${gradientId}-side`;
  const strokeGradient = shape.stroke && typeof shape.strokeColor !== "string" ? shape.strokeColor : null;
  return (
    <svg className="canvas-shape" aria-hidden="true">
      {strokeGradient && <GradientDefinition gradient={strokeGradient} id={strokeId} width={width} height={height} />}
      {shape.fillColors.map((fill, index) => <PaintSvg key={index} shape={shape} fill={fill} id={index === 0 ? gradientId : `${gradientId}-${index}`} width={width} height={height} />)}
      {shape.stroke && shape.strokeSide && <defs><StrokeSide shape={shape} path={shape.stroke} id={sideId} /></defs>}
      {shape.stroke && <path clipPath={shape.strokeSide === "inside" ? `url(#${sideId})` : undefined} mask={shape.strokeSide === "outside" ? `url(#${sideId})` : undefined} d={pathToString(shape.stroke)} fill="none" stroke={typeof shape.strokeColor === "string" ? shape.strokeColor : `url(#${strokeId})`} strokeWidth={shape.strokeWidth}
        strokeLinecap={shape.strokeCap} strokeLinejoin={shape.strokeJoin} strokeMiterlimit={STROKE_MITER_LIMIT} strokeDasharray={shape.strokeDash?.join(" ")} />}
    </svg>
  );
}

/** 辺ごとの線を描く SVG。 */
export function BorderSvg({ width, height, style, resolve }: { width: number; height: number; style: BoxStyle; resolve: (color: Color) => string }) {
  const paths = borderPaths(width, height, style, resolve);
  const clip = borderClip(width, height, style);
  return paths.length > 0 && <svg className="canvas-shape canvas-border" aria-hidden="true" style={clip ? { clipPath: `path("${pathToString(clip)}")` } : undefined}>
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
