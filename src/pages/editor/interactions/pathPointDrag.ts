import type { PointerEvent } from "react";

import type { CanvasContext } from "@/pages/editor/interactions/context.ts";
import { dragPathPoint } from "@/pages/editor/dragging.ts";
import { listLocatedNodes } from "@/document/geometry.ts";
import type { PathNode } from "@/document/types";
import type { PathPointPart } from "@/document/pathEdit.ts";
import { findNode, setPath } from "@/document/commands/index.ts";

/** パスの点とハンドルの移動。点を掴むと `onSelect` で選ぶ。 */
export function pathPointDrag({ editor, active, shown, canStart, worldPoint }: CanvasContext, onSelect: (point: { nodeId: string; index: number }) => void) {
  function start(event: PointerEvent<SVGElement>, node: PathNode, index: number, part: PathPointPart) {
    if (!canStart("pathPoint", event)) return;
    const located = listLocatedNodes(shown).find((item) => item.node.id === node.id);
    if (!located) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    editor.beginPreview();
    active.set({ kind: "pathPoint", drag: { original: editor.design(), world: located.world, node, index, part, pointerId: event.pointerId } });
    if (part === "anchor") onSelect({ nodeId: node.id, index });
  }

  function move(event: PointerEvent<SVGElement>) {
    const operation = active.get();
    if (operation?.kind !== "pathPoint" || operation.drag.pointerId !== event.pointerId) return;
    const { original, world, node, index, part } = operation.drag;
    const commands = dragPathPoint(node, world, index, part, worldPoint(event));
    if (!commands) return;
    const result = setPath(original, node.id, { commands });
    if (editor.reportFailure(result)) return;
    editor.previewDocument(result.value);
  }

  function finish(pointerId: number) {
    const operation = active.get();
    if (operation?.kind !== "pathPoint" || operation.drag.pointerId !== pointerId) return;
    active.set(null);
    const { node } = operation.drag;
    const final = findNode(editor.design(), node.id);
    editor.finishPreview(final?.type === "path" && JSON.stringify(final.commands) !== JSON.stringify(node.commands));
  }

  function cancel() {
    if (active.get()?.kind !== "pathPoint") return;
    active.set(null);
    editor.finishPreview(false);
  }

  return { start, move, finish, cancel };
}
