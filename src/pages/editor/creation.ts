import type { AddNodeInput } from "@/document/commands/index.ts";
import type { ShapeDrawTool } from "@/pages/editor/types";
import { DEFAULT_NOTE_HEIGHT, DEFAULT_NOTE_WIDTH, type Document, type DocumentNode, type Geometry } from "@/document/types";

export type CreateKind = "rectangle" | "ellipse" | "frame" | "text";
type NewElementKind = CreateKind | "image";

const ROOT_START = { x: 80, y: 80 };
const CASCADE_STEP = 28;
const OTHER_ELEMENTS_RESET_AFTER = 8;
// 大きいフレームは通常の要素より早く起点へ戻す。
const FRAMES_RESET_AFTER = 6;
const FRAME_CHILD_START = { x: 24, y: 50 };
const INITIAL_SIZE: Record<NewElementKind, Pick<Geometry, "width" | "height">> = {
  rectangle: { width: 184, height: 112 },
  ellipse: { width: 112, height: 112 },
  frame: { width: 360, height: 260 },
  text: { width: 220, height: 48 },
  image: { width: 240, height: 160 },
};

function rootPlacement(document: Document, resetAfter: number) {
  // 6件なら 0→1→…→5→0 の順に配置し、7件目で起点に戻る。
  const positionInCycle = document.children.length % resetAfter;
  const offset = positionInCycle * CASCADE_STEP;
  return { x: ROOT_START.x + offset, y: ROOT_START.y + offset };
}

function placement(kind: NewElementKind, document: Document, selected: DocumentNode | undefined): { x: number; y: number; parentId?: string } {
  if (kind === "frame") return rootPlacement(document, FRAMES_RESET_AFTER);
  if (selected?.type === "frame") return { parentId: selected.id, ...FRAME_CHILD_START };
  return rootPlacement(document, OTHER_ELEMENTS_RESET_AFTER);
}

export function creationInput(kind: CreateKind, document: Document, selected?: DocumentNode): AddNodeInput {
  const geometry = { ...placement(kind, document, selected), ...INITIAL_SIZE[kind] };
  return kind === "text" ? { type: kind, content: "テキスト", ...geometry } : { type: kind, ...geometry };
}

const ICON_SIZE = 24;

/** 作成ツールのアイコンで選んだアイコンを置く位置。フレームを選んでいればその中、そうでなければキャンバスの見えている範囲の中央。 */
export function iconCreationInput(selected: DocumentNode | undefined, icon: string, center: { x: number; y: number }): AddNodeInput {
  const position = selected?.type === "frame" ? { parentId: selected.id, ...FRAME_CHILD_START } : { x: Math.round(center.x - ICON_SIZE / 2), y: Math.round(center.y - ICON_SIZE / 2) };
  return { type: "icon", icon, name: icon, ...position, width: ICON_SIZE, height: ICON_SIZE };
}

export function imageCreationInput(document: Document, selected: DocumentNode | undefined, filename: string, source: string): AddNodeInput {
  return {
    type: "image", source, name: filename.replace(/\.[^.]+$/, "") || "画像",
    ...placement("image", document, selected), ...INITIAL_SIZE.image,
  };
}

const MIN_DRAWN_SIZE = 4;

// 描くツールで描いた外接枠から作る要素。小さすぎる枠は誤操作として作らないが、テキストはクリックした位置に既定の大きさで置く。
export function drawnElementInput(tool: ShapeDrawTool, geometry: Geometry, parentId?: string): AddNodeInput | null {
  const tooSmall = geometry.width < MIN_DRAWN_SIZE || geometry.height < MIN_DRAWN_SIZE;
  // メモはクリックした位置に既定の幅で置く。高さは本文に合わせるので、ドラッグした幅だけを使う。
  if (tool === "note") {
    const width = geometry.width < MIN_DRAWN_SIZE ? DEFAULT_NOTE_WIDTH : geometry.width;
    return { type: "note", content: "", x: geometry.x, y: geometry.y, width, height: DEFAULT_NOTE_HEIGHT };
  }
  if (tool === "text") {
    const box = tooSmall ? { x: geometry.x, y: geometry.y, ...INITIAL_SIZE.text } : geometry;
    return { type: "text", content: "テキスト", parentId, ...box };
  }
  if (tooSmall) return null;
  return { type: tool, parentId, ...geometry };
}
