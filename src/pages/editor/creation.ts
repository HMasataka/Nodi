import type { AddNodeInput } from "@/document/commands/index.ts";
import type { ShapeDrawTool } from "@/pages/editor/types";
import { DEFAULT_NOTE_HEIGHT, DEFAULT_NOTE_WIDTH, type Document, type DocumentNode, type Geometry } from "@/document/types";

const ROOT_START = { x: 80, y: 80 };
const CASCADE_STEP = 28;
const RESET_AFTER = 8;
const FRAME_CHILD_START = { x: 24, y: 50 };
const TEXT_SIZE = { width: 220, height: 48 };
const IMAGE_SIZE = { width: 240, height: 160 };

/** 取り込んだ画像と SVG を置く位置。フレームを選んでいればその中、そうでなければ最上位の要素の数だけずらした位置。 */
export function creationPlacement(document: Document, selected: DocumentNode | undefined): { x: number; y: number; parentId?: string } {
  if (selected?.type === "frame") return { parentId: selected.id, ...FRAME_CHILD_START };
  // 8件なら 0→1→…→7→0 の順に配置し、9件目で起点に戻る。
  const offset = document.children.length % RESET_AFTER * CASCADE_STEP;
  return { x: ROOT_START.x + offset, y: ROOT_START.y + offset };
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
    ...creationPlacement(document, selected), ...IMAGE_SIZE,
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
    const box = tooSmall ? { x: geometry.x, y: geometry.y, ...TEXT_SIZE } : geometry;
    return { type: "text", content: "テキスト", parentId, ...box };
  }
  if (tooSmall) return null;
  return { type: tool, parentId, ...geometry };
}
