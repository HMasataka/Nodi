import type { PointerEvent, ReactNode } from "react";

import type { NodeInteraction } from "@/pages/editor/components/molecules/CanvasNode/nodeView.ts";
import { orientationStyle } from "@/pages/editor/canvasStyles";
import type { PathNode } from "@/document/types";
import type { PathPointPart } from "@/document/pathEdit.ts";

/** 選んでいるパスの点とハンドル。点を動かす操作が渡されていないときは出さない。 */
export function PathControls({ node, zoom, interaction }: { node: PathNode; zoom: number; interaction: NodeInteraction }) {
  if (!interaction.onPathPointPointerDown) return null;
  const selected = interaction.selectedPathPoint?.nodeId === node.id ? interaction.selectedPathPoint.index : null;
  const handles: ReactNode[] = [];
  const anchors: ReactNode[] = [];
  let previous: { x: number; y: number; index: number } | null = null;
  node.commands.forEach((command, index) => {
    if (command.kind === "close") return;
    const handler = (part: PathPointPart) => ({
      onPointerDown: (event: PointerEvent<SVGElement>) => interaction.onPathPointPointerDown?.(event, node, index, part),
      onPointerMove: interaction.onPathPointPointerMove,
      onPointerUp: (event: PointerEvent<SVGElement>) => interaction.onPathPointPointerUp?.(event.pointerId),
      onPointerCancel: interaction.onPathPointPointerCancel,
      onLostPointerCapture: interaction.onPathPointPointerCancel,
    });
    const x = command.x * node.width;
    const y = command.y * node.height;
    // ハンドルは細い線の先に 6px の丸を付ける。点を選んでいるときは、その点に付くハンドルだけを出す。
    const bezierHandle = (key: string, part: PathPointPart, from: { x: number; y: number }, to: { x: number; y: number }) =>
      <g key={key} className="path-handle">
        <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} strokeWidth={1 / zoom} />
        <circle data-path-control={key} cx={to.x} cy={to.y} r={3 / zoom} strokeWidth={1 / zoom} {...handler(part)} />
      </g>;
    if (command.kind === "cubic" && previous) {
      if (selected === null || selected === previous.index) {
        handles.push(bezierHandle(`in-${index}`, "in", { x: previous.x * node.width, y: previous.y * node.height },
          { x: command.x1 * node.width, y: command.y1 * node.height }));
      }
      if (selected === null || selected === index) {
        handles.push(bezierHandle(`out-${index}`, "out", { x, y }, { x: command.x2 * node.width, y: command.y2 * node.height }));
      }
    }
    // 点は白地に紫の枠の 8px 角にし、選んだ点だけ紫で塗る。
    anchors.push(<rect key={`anchor-${index}`} className={`path-anchor${selected === index ? " is-selected" : ""}`}
      data-path-control={`anchor-${index}`} x={x - 4 / zoom} y={y - 4 / zoom} width={8 / zoom} height={8 / zoom} strokeWidth={1 / zoom}
      {...handler("anchor")} />);
    previous = { x: command.x, y: command.y, index };
  });
  return <svg className="path-controls" aria-label="パスの点とハンドル" style={{ left: node.x, top: node.y, width: node.width, height: node.height,
    ...orientationStyle(node) }}>
    {handles}
    {anchors}
  </svg>;
}
