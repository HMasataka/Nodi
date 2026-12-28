import type { PathPointPart } from "@/document/pathEdit.ts";
import type { Point } from "@/pages/editor/geometry";
import type { RecoveryDraft } from "@/persistence/recovery";
import type { SlotArea } from "@/pages/editor/slots.ts";
import type { SnapGuide } from "@/pages/editor/snapping.ts";
import type { Transform } from "@/document/transform.ts";
import type { Document, DocumentNode, PathNode } from "@/document/types";

export type RecoveryStatus = { kind: "checking" } | { kind: "none" } | { kind: "available"; draft: RecoveryDraft } | { kind: "error"; message: string };

export interface SingleDragState {
  mode: "move" | "resize";
  // リサイズで掴んだつまみ。1 は右端・下端。
  corner?: { x: 0 | 1; y: 0 | 1 };
  original: Document;
  // original を解決した文書。見た目の位置とスナップの相手はこちらから求める。
  resolved: Document;
  id: string;
  pointerId: number;
  clientX: number;
  clientY: number;
  // 掴んだ要素の、resolved での値。アニメーションの途中の値は含まない。
  base: DocumentNode;
  parentTransform: Transform;
  zoom: number;
}

export interface GroupDragState {
  mode: "group";
  ids: string[];
  original: Document;
  resolved: Document;
  pointerId: number;
  clientX: number;
  clientY: number;
  zoom: number;
}

export type DragState = SingleDragState | GroupDragState;

/** 画面に出す文書。`resolved` は解決した文書、`shown` はそれに再生中のアニメーションを当てた、見えているとおりの文書。 */
export interface ScreenDocuments { resolved: Document; shown: Document }

export interface PanState { pointerId: number; clientX: number; clientY: number; scrollLeft: number; scrollTop: number }
export interface SelectionRegion { pointerId: number; start: Point; end: Point; additive: boolean }
export type DrawTool = "select" | "frame" | "rectangle" | "ellipse" | "path" | "text" | "note";
// ドラッグで外接枠を描いて作るツール。ペン（path）は点を打って描く。
export type ShapeDrawTool = Exclude<DrawTool, "select" | "path">;
export interface DrawingState { pointerId: number; tool: ShapeDrawTool; start: Point; end: Point; parentId: string | null; parentTransform: Transform }
export interface PenState { points: Point[]; cursor: Point; parentId: string | null; parentTransform: Transform }

/** パスの点かハンドルのドラッグ。`world` は、掴んだときに画面に出ていたパスの座標から文書の座標への変換。 */
export interface PathPointDragState { original: Document; world: Transform; node: PathNode; index: number; part: PathPointPart; pointerId: number }

/** 要素を slot の範囲へドラッグして入れるための、掴んだときの slot の範囲と、今の位置で入る先・動かした量。 */
export interface SlotDragState { areas: SlotArea[]; target: SlotArea | null; delta: Point }

/** キャンバスで進んでいる操作。同時に進むのは 1 つだけ。ペンで描いている途中は表示を移動できるので、移動が終わるまで描きかけを預かる。 */
export type CanvasOperation =
  | { kind: "drag"; drag: DragState; guides: SnapGuide[]; slot: SlotDragState | null }
  | { kind: "pathPoint"; drag: PathPointDragState }
  | { kind: "draw"; drawing: DrawingState }
  | { kind: "pen"; pen: PenState }
  | { kind: "marquee"; region: SelectionRegion }
  | { kind: "pan"; pan: PanState; pen: PenState | null };
