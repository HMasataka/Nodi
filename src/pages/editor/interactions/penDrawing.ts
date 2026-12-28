import type { PointerEvent } from "react";

import { drawingParentTransform } from "@/pages/editor/geometry";
import { type CanvasContext, frameIdAt } from "@/pages/editor/interactions/context.ts";
import { extendPen, finishPenInput, MAX_PEN_POINTS, penLocalPoint } from "@/pages/editor/pen.ts";
import { penDraft, withoutPenDraft } from "@/pages/editor/canvasOperation.ts";

/** ペンで点を打ってパスを作る操作。描きかけは、押していない間も続く。 */
export function penDrawing({ editor, agentApi, active, shown, zoom, setDrawTool, canStart, worldPoint }: CanvasContext) {
  function press(event: PointerEvent<HTMLDivElement>) {
    if (active.get()?.kind === "pen") addPoint(event);
    else start(event);
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!canStart("pen", event)) return;
    event.preventDefault();
    event.stopPropagation();
    const parentId = frameIdAt(event);
    const parentTransform = drawingParentTransform(editor.design(), shown, parentId);
    if (!parentTransform) return;
    const point = penLocalPoint(worldPoint(event), parentTransform);
    active.set({ kind: "pen", pen: { parentId, parentTransform, points: [point], cursor: point } });
  }

  function addPoint(event: PointerEvent<HTMLDivElement>) {
    const operation = active.get();
    if (operation?.kind !== "pen" || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const result = extendPen(operation.pen, penLocalPoint(worldPoint(event), operation.pen.parentTransform), zoom);
    if (result.kind === "close") finish(true);
    else if (result.kind === "limit") editor.setError(`ペンで追加できる点は${MAX_PEN_POINTS}個までです`);
    else if (result.kind === "append") active.set({ kind: "pen", pen: result.draft });
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const operation = active.get();
    if (operation?.kind !== "pen") return;
    active.set({ kind: "pen", pen: { ...operation.pen, cursor: penLocalPoint(worldPoint(event), operation.pen.parentTransform) } });
  }

  function finish(closed: boolean) {
    const pen = penDraft(active.get());
    const input = pen && finishPenInput(pen, closed);
    if (!input) return;
    const result = agentApi.add(input);
    if (editor.reportFailure(result)) return;
    cancel();
    editor.setSelectedId(result.value.id);
    setDrawTool("select");
  }

  function cancel() { active.set(withoutPenDraft(active.get())); }

  return { press, move, finish, cancel };
}
