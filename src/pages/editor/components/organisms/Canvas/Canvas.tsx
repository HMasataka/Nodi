import type { PointerEvent, Ref } from "react";

import { commitEditingField } from "@/pages/editor/editingField.ts";
import { ResizeHandle } from "@/pages/editor/components/atoms/ResizeHandle";
import type { SnapGuide } from "@/pages/editor/snapping";
import { type CanvasCamera, selectionBounds } from "@/pages/editor/camera.ts";
import { CanvasNodes, type NodeInteraction, SelectableContext, sizeLabel } from "@/pages/editor/components/molecules/CanvasNode";
import { canvasSurfaceStyle, canvasWorldStyle, drawPreviewStyle, selectionPreviewStyle } from "@/pages/editor/canvasStyles";
import type { Document, Geometry } from "@/document/types";
import { drawingGeometry, marqueeTargets, RESIZE_CORNERS } from "@/pages/editor/geometry";
import type { DrawingState, DrawTool, PenState } from "@/pages/editor/types";
import { NavigationArrow, PenPreview, SnapGuides, SpacingGuides, TextIconGuides } from "@/pages/editor/components/organisms/Canvas/CanvasGuides.tsx";
import type { SelectionSpacing, TextIconAlignment } from "@/document/commands/index.ts";

// 範囲の四隅のつまみと寸法の札。表示だけで、つまみは動かせない。
function BoundsMarks({ size }: { size: { width: number; height: number } }) {
  return <>
    {RESIZE_CORNERS.map((corner) => <ResizeHandle key={`${corner.x}${corner.y}`} corner={corner} onPointerDown={() => {}} />)}
    <span className="canvas-size-label" aria-hidden="true">{sizeLabel(size.width, size.height)}</span>
  </>;
}

function SelectionBounds({ bounds }: { bounds: Geometry }) {
  return <div className="selection-bounds" style={{ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }}>
    <BoundsMarks size={bounds} />
  </div>;
}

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
  /** 選んだ要素と、押したときに切り替わる画面の位置。 */
  navigation?: { from: Geometry | null; to: Geometry | null };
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
            <SelectableContext.Provider value={props.selectable ?? null}>
              <CanvasNodes nodes={design.children} selectedId={selectedId} selectedIds={selectedIds} interaction={interaction} zoom={zoom} />
            </SelectableContext.Provider>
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
            {props.focusBounds && <SelectionBounds bounds={props.focusBounds} />}
            {props.navigation?.from && props.navigation.to && <NavigationArrow from={props.navigation.from} to={props.navigation.to} zoom={zoom} />}
            {groupBounds && <SelectionBounds bounds={groupBounds} />}
            {marqueeHits.map((hit) => <div key={hit.id} className="marquee-hit"
              style={{ left: hit.bounds.x, top: hit.bounds.y, width: hit.bounds.width, height: hit.bounds.height }} />)}
            {selection && <div className="selection-preview" style={selectionPreviewStyle(selection)} />}
            <SnapGuides guides={guides} />
            {spacing && !spacing.error && <SpacingGuides spacing={spacing} zoom={zoom} />}
            {textIcon?.measurement && <TextIconGuides measurement={textIcon.measurement} zoom={zoom} />}
            {drawing && preview && <div className="draw-preview" style={drawPreviewStyle(preview, drawing.parentTransform)}>
              <span className={`draw-preview-shape${drawing.tool === "ellipse" ? " is-ellipse" : ""}`} />
              <BoundsMarks size={preview} />
            </div>}
            {pen && <PenPreview pen={pen} zoom={zoom} />}
          </div>
        </div>
      </section>
    </div>
  );
}
