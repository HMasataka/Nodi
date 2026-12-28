import type { PointerEvent } from "react";

import type { AgentApi } from "@/agent/api";
import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import type { Point } from "@/pages/editor/geometry";
import type { Store } from "@/pages/editor/store.ts";
import type { CanvasOperation, DrawTool, ScreenDocuments } from "@/pages/editor/types";

/** キャンバスの操作の処理に渡す、文書と画面。 */
export interface CanvasContext extends ScreenDocuments {
  editor: DocumentStore;
  agentApi: AgentApi;
  /** 進んでいる操作。何もしていなければ null。 */
  active: Store<CanvasOperation | null>;
  drawTool: DrawTool;
  setDrawTool(tool: DrawTool): void;
  zoom: number;
  canStart(kind: CanvasOperation["kind"], event: PointerEvent<Element>): boolean;
  /** 押した位置の、文書の座標。 */
  worldPoint(event: PointerEvent<Element>): Point;
}

/** 押した位置を囲むフレームの ID。 */
export function frameIdAt(event: PointerEvent<Element>): string | null {
  return event.target instanceof Element ? event.target.closest("[data-frame-id]")?.getAttribute("data-frame-id") ?? null : null;
}
