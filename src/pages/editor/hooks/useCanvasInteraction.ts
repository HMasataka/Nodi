import { type PointerEvent, useEffect, useState } from "react";

import { cameraWorldPoint } from "@/pages/editor/camera.ts";
import type { CanvasContext } from "@/pages/editor/interactions/context.ts";
import type { EditorSession } from "@/pages/editor/hooks/useEditorDocument";
import { isTextEditingTarget } from "@/pages/editor/shortcuts.ts";
import { marquee } from "@/pages/editor/interactions/marquee.ts";
import { nodeDrag } from "@/pages/editor/interactions/nodeDrag.ts";
import { pathPointDrag } from "@/pages/editor/interactions/pathPointDrag.ts";
import { penDrawing } from "@/pages/editor/interactions/penDrawing.ts";
import { shapeDrawing } from "@/pages/editor/interactions/shapeDrawing.ts";
import { useCanvasViewport } from "@/pages/editor/hooks/useCanvasViewport";
import { useSpacePressed } from "@/pages/editor/hooks/useSpacePressed.ts";
import { canStartOperation, isDragging, penDraft } from "@/pages/editor/canvasOperation.ts";
import type { CanvasOperation, DrawTool, ScreenDocuments } from "@/pages/editor/types";
import { createStore, useStore } from "@/pages/editor/store.ts";

/** キャンバスの操作。進んでいる操作を 1 つだけ持ち、ポインタとキーの入力を操作ごとの処理へ振り分ける。 */
export function useCanvasInteraction(session: EditorSession, [drawTool, setDrawToolState]: [DrawTool, (tool: DrawTool) => void], { resolved, shown }: ScreenDocuments) {
  const { state: { history }, editor, agentApi, isDialogOpen } = session;
  const [active] = useState(() => createStore<CanvasOperation | null>(null));
  const operation = useStore(active);
  const spacePressed = useSpacePressed();
  const [selectedPathPoint, setSelectedPathPoint] = useState<{ nodeId: string; index: number } | null>(null);

  const canStart: CanvasContext["canStart"] = (kind, event) =>
    canStartOperation(kind, { active: active.get(), tool: drawTool, button: event.button, spacePressed: spacePressed.current });
  const viewport = useCanvasViewport(session, active, canStart);
  const { camera, viewportRef } = viewport;

  const context: CanvasContext = {
    editor, agentApi, active, resolved, shown, drawTool, setDrawTool, zoom: camera.zoom, canStart,
    worldPoint(event) {
      const rect = viewportRef.current!.getBoundingClientRect();
      return cameraWorldPoint(camera, { x: event.clientX - rect.left, y: event.clientY - rect.top });
    },
  };
  const node = nodeDrag(context);
  const pathPoint = pathPointDrag(context, setSelectedPathPoint);
  const shape = shapeDrawing(context);
  const pen = penDrawing(context);
  const selection = marquee(context);

  function setDrawTool(tool: DrawTool) {
    pathPoint.cancel();
    if (tool !== drawTool) {
      pen.cancel();
      shape.cancel();
    }
    setDrawToolState(tool);
  }

  // 元に戻す・やり直すを今できるか。ボタンの表示と実行の両方で使う。
  function canStepHistory(direction: "undo" | "redo"): boolean {
    const steps = direction === "undo" ? history.past : history.future;
    return steps.length > 0 && !isDragging(active.get()) && !penDraft(active.get());
  }

  function stepHistory(direction: "undo" | "redo") {
    if (canStepHistory(direction)) editor.stepHistory(direction);
  }

  function onWorldPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (drawTool === "path") pen.press(event);
    else if (drawTool !== "select") shape.start(event);
    else selection.start(event);
  }

  // Esc で進んでいる操作を取り消す。取り消すものがなければ false を返す。
  function cancelByEscape(): boolean {
    const current = active.get();
    if (current?.kind === "pathPoint") pathPoint.cancel();
    else if (current?.kind === "marquee") selection.cancel();
    // 選択ツールに戻すと、描きかけも取り消す。
    else if (current?.kind === "draw" || penDraft(current)) setDrawTool("select");
    else return false;
    return true;
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isDialogOpen) return;
      if (event.key === "Escape" && cancelByEscape()) event.preventDefault();
      if (event.key === "Enter" && penDraft(active.get()) && !isTextEditingTarget(event.target)) { pen.finish(false); event.preventDefault(); }
    }
    // 掴んでいる要素が画面から消えると（パスの点は、選択が変わると消える）、終わりの通知は要素ではなく document に届く。
    function onLostPointerCapture(event: globalThis.PointerEvent) {
      node.finish(event.pointerId);
      pathPoint.cancel();
    }
    // ショートカット（window で受ける）より先に、描画中の Esc や Enter を処理する。
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("lostpointercapture", onLostPointerCapture);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("lostpointercapture", onLostPointerCapture);
    };
  });

  return {
    viewport, drawTool, setDrawTool, stepHistory, canUndo: canStepHistory("undo"), canRedo: canStepHistory("redo"),
    isDragging: () => isDragging(active.get()),
    /** キャンバスに描く、進んでいる操作の途中の様子。 */
    preview: {
      drawing: operation?.kind === "draw" ? operation.drawing : null,
      pen: penDraft(operation),
      selection: operation?.kind === "marquee" ? operation.region : null,
      guides: operation?.kind === "drag" ? operation.guides : [],
      slotDropBounds: operation?.kind === "drag" ? operation.slot?.target?.bounds ?? null : null,
      selectedPathPoint,
    },
    /** キャンバスに渡す、ポインタの操作の処理。 */
    handlers: {
      onNodePointerDown: node.start, onResizePointerDown: node.startResize, onNodePointerMove: node.move, onNodePointerUp: node.finish,
      onPathPointPointerDown: pathPoint.start, onPathPointPointerMove: pathPoint.move, onPathPointPointerUp: pathPoint.finish, onPathPointPointerCancel: pathPoint.cancel,
      onPanPointerDown: viewport.startPan, onPanPointerMove: viewport.continuePan, onPanPointerUp: viewport.finishPan,
      onWorldPointerDown,
      onWorldDoubleClick: () => pen.finish(false),
      onWorldPointerMove: (event: PointerEvent<HTMLDivElement>) => { shape.move(event); pen.move(event); selection.move(event); },
      onWorldPointerUp: (event: PointerEvent<HTMLDivElement>) => { shape.finish(event); selection.finish(event); },
      onWorldPointerCancel: (pointerId: number) => { shape.cancel(pointerId); selection.cancel(pointerId); },
    },
  };
}
