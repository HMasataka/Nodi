import { absoluteGeometry } from "@/document/geometry.ts";
import { clampZoom } from "@/pages/editor/viewport.ts";
import type { Document, Geometry } from "@/document/types.ts";

// スクロール位置は仮想的な画面px。DOMのscrollLeft/Topには代入しない。
export interface CanvasCamera { zoom: number; scrollLeft: number; scrollTop: number }
// 要素や原点を画面に出すときに空ける余白（画面px）。
const VIEW_MARGIN = 64;
export const INITIAL_CAMERA: CanvasCamera = { zoom: 1, scrollLeft: -VIEW_MARGIN, scrollTop: -VIEW_MARGIN };

export function cameraWorldPoint(camera: CanvasCamera, point: { x: number; y: number }) {
  return { x: (point.x + camera.scrollLeft) / camera.zoom, y: (point.y + camera.scrollTop) / camera.zoom };
}

export function initialCamera(document: Document, size: { width: number; height: number }): CanvasCamera {
  const first = document.children.find((node) => node.type === "frame") ?? document.children[0];
  const bounds = first ? absoluteGeometry(document, first.id) : null;
  return bounds ? focusCamera(bounds, size, 1) : { ...INITIAL_CAMERA };
}

export function zoomCamera(camera: CanvasCamera, requestedZoom: number, point: { x: number; y: number }): CanvasCamera {
  const zoom = clampZoom(requestedZoom);
  const ratio = zoom / camera.zoom;
  return { zoom, scrollLeft: (camera.scrollLeft + point.x) * ratio - point.x,
    scrollTop: (camera.scrollTop + point.y) * ratio - point.y };
}

export function focusCamera(bounds: Geometry, size: { width: number; height: number }, currentZoom: number): CanvasCamera {
  const zoom = Math.min(currentZoom, Math.max(1, size.width - VIEW_MARGIN) / bounds.width, Math.max(1, size.height - VIEW_MARGIN) / bounds.height);
  return { zoom, scrollLeft: (bounds.x + bounds.width / 2) * zoom - size.width / 2,
    scrollTop: (bounds.y + bounds.height / 2) * zoom - size.height / 2 };
}

// 撮影のため、範囲全体が余白なしで画面に収まる倍率（等倍を超えない）で、範囲の中心を画面の中心に置く。
// オフセットは整数の px にそろえ、等倍で撮るときに範囲の端が画素の境目に乗るようにする。
export function captureCamera(bounds: Geometry, size: { width: number; height: number }): CanvasCamera {
  const zoom = Math.min(1, size.width / Math.max(1, bounds.width), size.height / Math.max(1, bounds.height));
  return { zoom, scrollLeft: Math.round((bounds.x + bounds.width / 2) * zoom - size.width / 2),
    scrollTop: Math.round((bounds.y + bounds.height / 2) * zoom - size.height / 2) };
}

export function cameraScreenGeometry(bounds: Geometry, camera: CanvasCamera): Geometry {
  return { x: bounds.x * camera.zoom - camera.scrollLeft, y: bounds.y * camera.zoom - camera.scrollTop,
    width: bounds.width * camera.zoom, height: bounds.height * camera.zoom };
}

// 指定した要素をすべて囲む外接枠（文書の座標）。囲む要素がないときは null。
export function selectionBounds(document: Document, ids: readonly string[]): Geometry | null {
  const boxes = ids.map((id) => absoluteGeometry(document, id)).filter((box): box is Geometry => !!box);
  if (boxes.length === 0) return null;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

// 最上位の要素をすべて囲む外接枠。要素がないときは null。
export function documentBounds(document: Document): Geometry | null {
  return selectionBounds(document, document.children.map((node) => node.id));
}

// 外接枠が余白付きで画面に収まる倍率で、枠の中心を画面の中心に置く。
export function fitCamera(bounds: Geometry, size: { width: number; height: number }): CanvasCamera {
  const zoom = clampZoom(Math.min(Math.max(1, size.width - VIEW_MARGIN) / Math.max(1, bounds.width), Math.max(1, size.height - VIEW_MARGIN) / Math.max(1, bounds.height)));
  return { zoom, scrollLeft: (bounds.x + bounds.width / 2) * zoom - size.width / 2,
    scrollTop: (bounds.y + bounds.height / 2) * zoom - size.height / 2 };
}
