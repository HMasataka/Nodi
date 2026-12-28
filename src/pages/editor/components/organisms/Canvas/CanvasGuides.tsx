import type { PenState } from "@/pages/editor/types";
import type { SnapGuide } from "@/pages/editor/snapping";
import { transformPoint } from "@/document/transform.ts";
import { distanceStyle, guideStyle } from "@/pages/editor/canvasStyles";
import type { SelectionSpacing, TextIconAlignment } from "@/document/commands/index.ts";

/** 動かしている要素がそろった位置の線と、要素どうしの距離。 */
export function SnapGuides({ guides }: { guides: readonly SnapGuide[] }) {
  return <>
    {guides.map((guide, index) => <div key={`${guide.orientation}:${index}`} className={`alignment-guide ${guide.orientation}`}
      style={guideStyle(guide)} />)}
    {guides.flatMap((guide, index) => guide.distance ? [<div key={`distance:${index}`}
      className={`snap-distance ${guide.orientation === "vertical" ? "is-vertical" : "is-horizontal"}`} style={distanceStyle(guide)}>
      <span className="snap-distance-label">{guide.distance.value}</span>
    </div>] : [])}
  </>;
}

/** 選んだ要素どうしの間隔。縦と横それぞれに、間を結ぶ線と距離を出す。 */
export function SpacingGuides({ spacing, zoom }: { spacing: { x?: SelectionSpacing; y?: SelectionSpacing }; zoom: number }) {
  return <svg className="spacing-guides" aria-hidden="true">
    {([spacing.x, spacing.y] as const).flatMap((measurement) => measurement?.intervals.map(({ from, to, distance }, index) => {
      const horizontal = measurement.axis === "x";
      const x1 = horizontal ? from.x + from.width : from.x + from.width / 2;
      const x2 = horizontal ? to.x : to.x + to.width / 2;
      const y1 = horizontal ? from.y + from.height / 2 : from.y + from.height;
      const y2 = horizontal ? to.y + to.height / 2 : to.y;
      return <g key={`${measurement.axis}:${index}`}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={1 / zoom} />
        <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 5 / zoom} fontSize={11 / zoom} textAnchor="middle">{Number(distance.toFixed(1))} px</text>
      </g>;
    }) ?? [])}
  </svg>;
}

/** 文字の行の中心とアイコンの中心のずれ。 */
export function TextIconGuides({ measurement, zoom }: { measurement: TextIconAlignment; zoom: number }) {
  return <svg className="text-icon-guides" aria-hidden="true">
    <line x1={measurement.fromX} x2={measurement.toX} y1={measurement.textY} y2={measurement.textY}
      strokeWidth={1 / zoom} />
    <circle cx={measurement.toX} cy={measurement.iconY} r={3 / zoom} strokeWidth={1 / zoom} />
    <text x={measurement.toX + 6 / zoom} y={measurement.textY - 5 / zoom} fontSize={11 / zoom}>
      {Number(measurement.offset.toFixed(1))} px
    </text>
  </svg>;
}

/** ペンで描いている途中の点と線。最後の点からポインタまでの次の線分は薄く出す。 */
export function PenPreview({ pen, zoom }: { pen: PenState; zoom: number }) {
  const points = pen.points.map((point) => transformPoint(pen.parentTransform, point));
  const cursor = transformPoint(pen.parentTransform, pen.cursor);
  return <svg className="pen-preview" aria-hidden="true">
    <polyline className="pen-path" points={points.map((point) => `${point.x},${point.y}`).join(" ")} strokeWidth={1.5 / zoom} />
    {points.length > 0 && <line className="pen-next-segment" x1={points[points.length - 1].x} y1={points[points.length - 1].y}
      x2={cursor.x} y2={cursor.y} strokeWidth={1 / zoom} />}
    {points.map((point, index) => <rect key={index} className={`path-anchor${index === points.length - 1 ? " is-selected" : ""}`}
      x={point.x - 4 / zoom} y={point.y - 4 / zoom} width={8 / zoom} height={8 / zoom} strokeWidth={1 / zoom} />)}
  </svg>;
}
