import type { PointerEvent } from "react";

import { drawnElementInput } from "@/pages/editor/creation";
import { type CanvasContext, frameIdAt } from "@/pages/editor/interactions/context.ts";
import { drawingGeometry, drawingParentTransform } from "@/pages/editor/geometry";

/** 外接枠を描いて要素を作る操作。 */
export function shapeDrawing({ editor, agentApi, active, shown, drawTool, setDrawTool, canStart, worldPoint }: CanvasContext) {
  function start(event: PointerEvent<HTMLDivElement>) {
    if (drawTool === "select" || drawTool === "path" || !canStart("draw", event)) return;
    event.preventDefault();
    event.stopPropagation();
    // メモはフレームの上でも最上位に置く。
    const parentId = drawTool === "note" ? null : frameIdAt(event);
    const parentTransform = drawingParentTransform(editor.design(), shown, parentId);
    if (!parentTransform) return;
    const point = worldPoint(event);
    active.set({ kind: "draw", drawing: { pointerId: event.pointerId, tool: drawTool, start: point, end: point, parentId, parentTransform } });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const operation = active.get();
    if (operation?.kind !== "draw" || operation.drawing.pointerId !== event.pointerId) return;
    active.set({ kind: "draw", drawing: { ...operation.drawing, end: worldPoint(event) } });
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const operation = active.get();
    if (operation?.kind !== "draw" || operation.drawing.pointerId !== event.pointerId) return;
    const { tool, start: from, parentId, parentTransform } = operation.drawing;
    active.set(null);
    const input = drawnElementInput(tool, drawingGeometry(from, worldPoint(event), parentTransform), parentId ?? undefined);
    if (!input) return;
    const result = agentApi.add(input);
    if (editor.reportFailure(result)) return;
    editor.setSelectedId(result.value.id);
    setDrawTool("select");
    // メモは置いたらそのまま本文を入力できるよう、プロパティの本文の欄へ移る。
    if (input.type === "note") requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("[data-note-content]")?.focus());
  }

  // `pointerId` を渡すと、そのポインタで描いているときだけ取り消す。
  function cancel(pointerId?: number) {
    const operation = active.get();
    if (operation?.kind === "draw" && (pointerId === undefined || operation.drawing.pointerId === pointerId)) active.set(null);
  }

  return { start, move, finish, cancel };
}
