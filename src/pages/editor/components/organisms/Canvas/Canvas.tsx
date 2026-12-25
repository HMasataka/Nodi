import type { PointerEvent, Ref } from "react";

import type { Document, Geometry } from "@/document/types";
import type { SelectionSpacing, TextIconAlignment } from "@/document/commands/index.ts";

import { commitEditingField } from "@/pages/editor/editingField.ts";
import { ResizeHandle } from "@/pages/editor/components/atoms/ResizeHandle";
import type { SnapGuide } from "@/pages/editor/snapping";
import { transformPoint } from "@/document/transform.ts";
import { type CanvasCamera, selectionBounds } from "@/pages/editor/camera.ts";
import { CanvasNodes, type NodeInteraction, sizeLabel } from "@/pages/editor/components/molecules/CanvasNode";
import { canvasSurfaceStyle, canvasWorldStyle, distanceStyle, drawPreviewStyle, guideStyle, selectionPreviewStyle } from "@/pages/editor/canvasStyles";
import { drawingGeometry, marqueeTargets, RESIZE_CORNERS } from "@/pages/editor/geometry";
import type { DrawingState, DrawTool, PenState } from "@/pages/editor/types";


interface CanvasProps extends NodeInteraction {
  design: Document;
  selectedId: string | null;
  selectedIds?: string[];
  zoom: number;
  camera?: CanvasCamera;
  viewportRef?: Ref<HTMLElement>;
  drawTool: DrawTool;
  drawing: DrawingState | null;
  pen: PenState | null;
  selection?: { start: { x: number; y: number }; end: { x: number; y: number } } | null;
  /** 範囲選択で選べる要素の ID。省略時はすべての要素。 */
  selectable?: ReadonlySet<string>;
  guides?: SnapGuide[];
  spacing?: { x?: SelectionSpacing; y?: SelectionSpacing; error?: string };
  textIcon?: { measurement?: TextIconAlignment; error?: string };
  /** インスタンスの中で上書きを編集している要素の範囲。選択枠と寸法を出す。 */
  focusBounds?: Geometry | null;
  /** 選んでいるインスタンスの slot の範囲。薄い紫の枠で示す。 */
  slotOutlines?: readonly Geometry[];
  /** 要素をドラッグして入れようとしている slot の範囲。濃い枠で示す。 */
  slotDropBounds?: Geometry | null;
  onPanPointerDown(event: PointerEvent<HTMLElement>): void;
  onPanPointerMove(event: PointerEvent<HTMLElement>): void;
  onPanPointerUp(pointerId: number): void;
  onWorldPointerDown(event: PointerEvent<HTMLDivElement>): void;
  onWorldDoubleClick(): void;
  onWorldPointerMove(event: PointerEvent<HTMLDivElement>): void;
  onWorldPointerUp(event: PointerEvent<HTMLDivElement>): void;
  onWorldPointerCancel(pointerId: number): void;
}

export function Canvas(props: CanvasProps) {
  const {
    design, selectedId, selectedIds, zoom, camera = { zoom, scrollLeft: 0, scrollTop: 0 }, viewportRef, drawTool, drawing, pen, selection, guides = [], spacing, textIcon,
    onPanPointerDown, onPanPointerMove, onPanPointerUp, onWorldDoubleClick,
    onWorldPointerDown, onWorldPointerMove, onWorldPointerUp, onWorldPointerCancel,
  } = props;
  const interaction: NodeInteraction = {
    onNodePointerDown: props.onNodePointerDown,
    onResizePointerDown: props.onResizePointerDown,
    onNodePointerMove: props.onNodePointerMove,
    onNodePointerUp: props.onNodePointerUp,
    onImageError: props.onImageError,
    onNodeEnter: props.onNodeEnter,
    onNodeLeave: props.onNodeLeave,
    onNodeClick: props.onNodeClick,
    onPathPointPointerDown: props.onPathPointPointerDown,
    onPathPointPointerMove: props.onPathPointPointerMove,
    onPathPointPointerUp: props.onPathPointPointerUp,
    onPathPointPointerCancel: props.onPathPointPointerCancel,
    selectedPathPoint: props.selectedPathPoint,
  };
  const marqueeHits = selection ? marqueeTargets(design, selection, props.selectable) : [];
  // 複数を選んでいるときは、まとめた範囲を枠・つまみ・寸法で示す。
  const groupBounds = selectedIds && selectedIds.length > 1 ? selectionBounds(design, selectedIds) : null;
  const preview = drawing ? drawingGeometry(drawing.start, drawing.end, drawing.parentTransform) : null;
  const penPoints = pen?.points.map((point) => transformPoint(pen.parentTransform, point)) ?? [];
  const penCursor = pen ? transformPoint(pen.parentTransform, pen.cursor) : null;

  return (
    <div className="canvas-container">
      <section ref={viewportRef} className="canvas-viewport" aria-label="キャンバス"
        onPointerDownCapture={(event) => { commitEditingField(); onPanPointerDown(event); }} onPointerMove={onPanPointerMove}
        onPointerUp={(event) => onPanPointerUp(event.pointerId)}
        onPointerCancel={(event) => onPanPointerUp(event.pointerId)}
        onLostPointerCapture={(event) => onPanPointerUp(event.pointerId)}>
        <div className={`canvas-surface${drawTool !== "select" ? " is-drawing" : ""}`} style={canvasSurfaceStyle(camera)}
            onPointerDown={onWorldPointerDown} onDoubleClick={onWorldDoubleClick}
            onPointerMove={onWorldPointerMove} onPointerUp={onWorldPointerUp}
            onPointerCancel={(event) => onWorldPointerCancel(event.pointerId)}
            onLostPointerCapture={(event) => onWorldPointerCancel(event.pointerId)}>
          <div className="canvas-world" style={canvasWorldStyle(camera)}>
            <CanvasNodes nodes={design.children} selectedId={selectedId} selectedIds={selectedIds} interaction={interaction} zoom={zoom} />
            {/* 最上位のフレームの名前を左上の上に出し、テーマを指定したフレームには名前の右にテーマ名の札を付ける。 */}
            {design.children.map((node) => node.type === "frame" && node.visible && <div key={`caption-${node.id}`} className="canvas-frame-caption" aria-hidden="true"
              style={{ left: node.x, top: node.y }}>
              <span className="canvas-frame-name">{node.name}</span>
              {node.theme !== undefined && <span className="canvas-theme-tag">{node.theme}</span>}
            </div>)}
            {props.slotOutlines?.map((bounds, index) => <div key={`slot-${index}`} className="slot-outline" aria-hidden="true"
              style={{ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }} />)}
            {props.slotDropBounds && <div className="slot-outline is-drop-target" aria-hidden="true"
              style={{ left: props.slotDropBounds.x, top: props.slotDropBounds.y, width: props.slotDropBounds.width, height: props.slotDropBounds.height }} />}
            {props.focusBounds && <div className="selection-bounds" style={{ left: props.focusBounds.x, top: props.focusBounds.y, width: props.focusBounds.width, height: props.focusBounds.height }}>
              {RESIZE_CORNERS.map((corner) => <ResizeHandle key={`${corner.x}${corner.y}`} corner={corner} onPointerDown={() => {}} />)}
              <span className="canvas-size-label" aria-hidden="true">{sizeLabel(props.focusBounds.width, props.focusBounds.height)}</span>
            </div>}
            {groupBounds && <div className="selection-bounds" style={{ left: groupBounds.x, top: groupBounds.y, width: groupBounds.width, height: groupBounds.height }}>
              {RESIZE_CORNERS.map((corner) => <ResizeHandle key={`${corner.x}${corner.y}`} corner={corner} onPointerDown={() => {}} />)}
              <span className="canvas-size-label" aria-hidden="true">{sizeLabel(groupBounds.width, groupBounds.height)}</span>
            </div>}
            {marqueeHits.map((hit) => <div key={hit.id} className="marquee-hit"
              style={{ left: hit.bounds.x, top: hit.bounds.y, width: hit.bounds.width, height: hit.bounds.height }} />)}
            {selection && <div className="selection-preview" style={selectionPreviewStyle(selection)} />}
            {guides.map((guide, index) => <div key={`${guide.orientation}:${index}`} className={`alignment-guide ${guide.orientation}`}
              style={guideStyle(guide)} />)}
            {guides.flatMap((guide, index) => guide.distance ? [<div key={`distance:${index}`}
              className={`snap-distance ${guide.orientation === "vertical" ? "is-vertical" : "is-horizontal"}`} style={distanceStyle(guide)}>
              <span className="snap-distance-label">{guide.distance.value}</span>
            </div>] : [])}
            {spacing && !spacing.error && <svg className="spacing-guides" aria-hidden="true">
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
            </svg>}
            {textIcon?.measurement && <svg className="text-icon-guides" aria-hidden="true">
              <line x1={textIcon.measurement.fromX} x2={textIcon.measurement.toX} y1={textIcon.measurement.textY} y2={textIcon.measurement.textY}
                strokeWidth={1 / zoom} />
              <circle cx={textIcon.measurement.toX} cy={textIcon.measurement.iconY} r={3 / zoom} strokeWidth={1 / zoom} />
              <text x={textIcon.measurement.toX + 6 / zoom} y={textIcon.measurement.textY - 5 / zoom} fontSize={11 / zoom}>
                {Number(textIcon.measurement.offset.toFixed(1))} px
              </text>
            </svg>}
            {drawing && preview && <div className="draw-preview" style={drawPreviewStyle(preview, drawing.parentTransform)}>
              <span className={`draw-preview-shape${drawing.tool === "ellipse" ? " is-ellipse" : ""}`} />
              {RESIZE_CORNERS.map((corner) => <ResizeHandle key={`${corner.x}${corner.y}`} corner={corner} onPointerDown={() => {}} />)}
              <span className="canvas-size-label" aria-hidden="true">{sizeLabel(preview.width, preview.height)}</span>
            </div>}
            {/* ペンで描いている途中は、置いた点と線を出し、最後の点からポインタまでの次の線分を薄く出す。 */}
            {pen && <svg className="pen-preview" aria-hidden="true">
              <polyline className="pen-path" points={penPoints.map((point) => `${point.x},${point.y}`).join(" ")} strokeWidth={1.5 / zoom} />
              {penCursor && penPoints.length > 0 && <line className="pen-next-segment" x1={penPoints[penPoints.length - 1].x} y1={penPoints[penPoints.length - 1].y}
                x2={penCursor.x} y2={penCursor.y} strokeWidth={1 / zoom} />}
              {penPoints.map((point, index) => <rect key={index} className={`path-anchor${index === penPoints.length - 1 ? " is-selected" : ""}`}
                x={point.x - 4 / zoom} y={point.y - 4 / zoom} width={8 / zoom} height={8 / zoom} strokeWidth={1 / zoom} />)}
            </svg>}
          </div>
        </div>
      </section>
    </div>
  );
}
