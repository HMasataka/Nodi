import { type CSSProperties, type HTMLAttributes, type PointerEvent, type ReactNode, useContext, useId, useMemo } from "react";

import { GrainOverlay } from "@/pages/editor/components/molecules/CanvasNode/GrainOverlay.tsx";
import { labelFlipStyle } from "@/pages/editor/canvasStyles";
import { RESIZE_CORNERS } from "@/pages/editor/geometry";
import { ResizeHandle } from "@/pages/editor/components/atoms/ResizeHandle";
import { ShadowFilter } from "@/pages/editor/components/molecules/CanvasNode/ShadowFilter.tsx";
import { usePressTarget } from "@/pages/editor/components/molecules/CanvasNode/pressTarget.ts";
import type { Color, DocumentNode } from "@/document/types";
import { CopyContext, MirrorContext, mirroredBy } from "@/pages/editor/components/molecules/CanvasNode/mirror.ts";
import type { NodeInteraction, NodeViewProps } from "@/pages/editor/components/molecules/CanvasNode/nodeView.ts";

// 寸法の札の文言。小数は四捨五入して整数で出す。
export function sizeLabel(width: number, height: number): string {
  return `${Math.round(width)} × ${Math.round(height)}`;
}

/** どの種類の要素にも付けるもの。`shadow` は中身より先、`handles` は中身のあとに置く。 */
export interface NodeParts {
  /** 要素ごとに違う、SVG の定義に付ける ID。 */
  id: string;
  shadowFilterId: string | undefined;
  selected: boolean;
  /** 外側のフレームの反転を重ねた、この要素の向き。 */
  mirrored: { x: boolean; y: boolean };
  /** 押したときに選ぶ要素。 */
  pressTarget: DocumentNode;
  pointerEvents: Pick<HTMLAttributes<HTMLElement>, "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onLostPointerCapture" | "onPointerEnter" | "onPointerLeave" | "onClick">;
  shadow: ReactNode;
  /** 要素の描かれている部分に重ねるノイズ。 */
  grain: ReactNode;
  handles: ReactNode;
}

export function useNodeParts({ node, selectedId, selectedIds, interaction }: NodeViewProps<DocumentNode>, resolve: (color: Color) => string): NodeParts {
  const id = useId();
  const outer = useContext(MirrorContext);
  const mirrored = useMemo(() => mirroredBy(outer, node), [outer, node]);
  const shadowFilterId = node.shadows.length > 0 ? `shadows-${id.replace(/[^a-zA-Z0-9_-]/g, "")}` : undefined;
  const finish = (event: PointerEvent<HTMLElement>) => interaction.onNodePointerUp(event.pointerId);
  return {
    id, shadowFilterId, mirrored, pressTarget: usePressTarget(node),
    selected: selectedIds.includes(node.id),
    pointerEvents: {
      onPointerMove: interaction.onNodePointerMove,
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
      onPointerEnter: interaction.onNodeEnter ? () => interaction.onNodeEnter?.(node.id) : undefined,
      onPointerLeave: interaction.onNodeLeave ? () => interaction.onNodeLeave?.(node.id) : undefined,
      onClick: interaction.onNodeClick ? (event) => { event.stopPropagation(); interaction.onNodeClick?.(node.id); } : undefined,
    },
    shadow: shadowFilterId && <ShadowFilter id={shadowFilterId} shadows={node.shadows} resolve={resolve} />,
    grain: node.grain && <GrainOverlay node={node} resolve={resolve} />,
    // 1つだけ選んでいるときに、四隅のつまみと寸法の札を出す。
    handles: selectedId === node.id && selectedIds.length === 1 && <>
      {RESIZE_CORNERS.map((corner) => <ResizeHandle key={`${corner.x}${corner.y}`} corner={corner}
        onPointerDown={(event) => interaction.onResizePointerDown(event, node, corner)} />)}
      <span className="canvas-size-label" aria-hidden="true" style={labelFlipStyle(mirrored)}>{sizeLabel(node.width, node.height)}</span>
    </>,
  };
}

interface NodeButtonProps {
  node: DocumentNode;
  parts: NodeParts;
  interaction: NodeInteraction;
  className: string;
  /** 省くと要素の名前。 */
  label?: string;
  style: CSSProperties;
  children: ReactNode;
}

/** フレーム以外の要素の外枠。押して選び、動かせる。 */
export function NodeButton({ node, parts, interaction, className, label = node.name, style, children }: NodeButtonProps) {
  // 粒を重ねるための写しは、押せるボタンの中に入るので、ボタンにしない。
  const Tag = useContext(CopyContext) ? "div" : "button";
  return <Tag type={Tag === "button" ? "button" : undefined} className={`${className}${parts.selected ? " is-selected" : ""}`} aria-label={label} aria-pressed={parts.selected} style={style}
    onPointerDown={(event) => interaction.onNodePointerDown(event, parts.pressTarget)} {...parts.pointerEvents}>
    {parts.shadow}
    {children}
    {parts.grain}
    {parts.handles}
  </Tag>;
}
