import type { PointerEvent } from "react";

import type { CanvasContext } from "@/pages/editor/interactions/context.ts";
import type { DocumentNode } from "@/document/types";
import type { ResizeCorner } from "@/pages/editor/geometry";
import { screenDeltaToDocument } from "@/pages/editor/viewport";
import { toggleSelection } from "@/pages/editor/selection";
import { dragGroup, dragNode, dropIntoSlot, grabNode } from "@/pages/editor/dragging.ts";
import { slotAreas, slotDropTarget } from "@/pages/editor/slots.ts";

/** 要素の移動とリサイズ。 */
export function nodeDrag({ editor, active, resolved, zoom, canStart, worldPoint }: CanvasContext) {
  function start(event: PointerEvent<HTMLElement>, node: DocumentNode) {
    if (!canStart("drag", event)) return;
    event.stopPropagation();
    if (event.shiftKey) {
      editor.setSelectedIds((ids) => toggleSelection(ids, node.id));
      return;
    }
    const grabbed = grabNode({ resolved }, node.id);
    if (!grabbed) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    editor.beginPreview();
    const pressed = { original: editor.design(), pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, zoom };
    const { selectedIds } = editor.get();
    if (selectedIds.length > 1 && selectedIds.includes(node.id)) {
      active.set({ kind: "drag", drag: { mode: "group", ids: selectedIds, resolved, ...pressed }, guides: [], slot: null });
      return;
    }
    // 要素を slot の範囲へドラッグして入れられるよう、ドラッグを始めたときの slot の範囲を求めておく。
    const slot = { areas: slotAreas(editor.design(), resolved), target: null, delta: { x: 0, y: 0 } };
    active.set({ kind: "drag", drag: { mode: "move", ...grabbed, ...pressed }, guides: [], slot });
    editor.setSelectedId(node.id);
  }

  function startResize(event: PointerEvent<HTMLSpanElement>, node: DocumentNode, corner: ResizeCorner = { x: 1, y: 1 }) {
    if (!canStart("drag", event)) return;
    event.stopPropagation();
    event.preventDefault();
    const grabbed = grabNode({ resolved }, node.id);
    if (!grabbed) return;
    event.currentTarget.parentElement?.setPointerCapture(event.pointerId);
    editor.beginPreview();
    active.set({ kind: "drag", guides: [], slot: null, drag: { mode: "resize", corner, ...grabbed, original: editor.design(),
      pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, zoom } });
    editor.setSelectedId(node.id);
  }

  function move(event: PointerEvent<HTMLElement>) {
    const operation = active.get();
    if (operation?.kind !== "drag" || operation.drag.pointerId !== event.pointerId) return;
    const { drag, slot } = operation;
    const delta = { x: screenDeltaToDocument(event.clientX - drag.clientX, drag.zoom), y: screenDeltaToDocument(event.clientY - drag.clientY, drag.zoom) };
    const moved = drag.mode === "group" ? dragGroup(drag, delta) : dragNode(drag, delta);
    const target = slot && drag.mode === "move" ? slotDropTarget(drag.original, slot.areas, worldPoint(event), drag.id) ?? null : null;
    active.set({ ...operation, guides: moved.guides, slot: slot && { ...slot, target, delta } });
    if (editor.reportFailure(moved.document)) return;
    if (moved.document.value !== editor.design()) editor.previewDocument(moved.document.value);
  }

  function finish(pointerId: number) {
    const operation = active.get();
    if (operation?.kind !== "drag" || operation.drag.pointerId !== pointerId) return;
    const { drag, slot } = operation;
    active.set(null);
    if (drag.mode === "move" && slot?.target) {
      const placed = dropIntoSlot(drag, slot.target, slot.delta);
      if (!editor.reportFailure(placed)) editor.previewDocument(placed.value);
    }
    // 掴んだときの大きさは解決後の値で格納値と違うことがあるため、文書が変わったかで判断する。
    editor.finishPreview(editor.design() !== drag.original);
  }

  return { start, startResize, move, finish };
}
