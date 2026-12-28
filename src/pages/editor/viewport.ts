import type { PanState } from "@/pages/editor/types";

export interface ScrollPosition { scrollLeft: number; scrollTop: number }

const WHEEL_LINE_PIXELS = 16;
const WHEEL_ZOOM_SENSITIVITY = 0.0015;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

export function panScroll(start: PanState, pointer: { clientX: number; clientY: number }): ScrollPosition {
  return {
    scrollLeft: start.scrollLeft - (pointer.clientX - start.clientX),
    scrollTop: start.scrollTop - (pointer.clientY - start.clientY),
  };
}

/** ホイールの移動量を px にする。`deltaMode` は単位（0: px、1: 行、2: ページ）で、`pageSize` は1ページの px。 */
export function wheelPixels(delta: number, deltaMode: number, pageSize: number): number {
  if (deltaMode === 1) return delta * WHEEL_LINE_PIXELS;
  return deltaMode === 2 ? delta * pageSize : delta;
}

export function zoomFromWheel(currentZoom: number, deltaY: number, deltaMode: number, viewportHeight: number): number {
  return clampZoom(currentZoom * Math.exp(-wheelPixels(deltaY, deltaMode, viewportHeight) * WHEEL_ZOOM_SENSITIVITY));
}

export function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

export function screenDeltaToDocument(delta: number, zoom: number): number {
  return delta / zoom;
}
