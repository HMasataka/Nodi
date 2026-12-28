import type { PointerEvent } from "react";

import type { CanvasContext } from "@/pages/editor/interactions/context.ts";
import { marqueeTargets } from "@/pages/editor/geometry";
import { selectableIds } from "@/pages/editor/selection";

/** 何もない場所からのドラッグで、囲んだ要素を選ぶ操作。 */
export function marquee({ editor, active, shown, canStart, worldPoint }: CanvasContext) {
  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || !canStart("marquee", event)) return;
    const point = worldPoint(event);
    active.set({ kind: "marquee", region: { pointerId: event.pointerId, start: point, end: point, additive: event.shiftKey } });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const operation = active.get();
    if (operation?.kind !== "marquee" || operation.region.pointerId !== event.pointerId) return;
    active.set({ kind: "marquee", region: { ...operation.region, end: worldPoint(event) } });
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const operation = active.get();
    if (operation?.kind !== "marquee" || operation.region.pointerId !== event.pointerId) return;
    const { start: from, additive } = operation.region;
    active.set(null);
    const ids = marqueeTargets(shown, { start: from, end: worldPoint(event) }, selectableIds(editor.design())).map(({ id }) => id);
    editor.setSelectedIds((current) => additive ? [...new Set([...current, ...ids])] : ids);
  }

  // `pointerId` を渡すと、そのポインタで囲んでいるときだけ取り消す。
  function cancel(pointerId?: number) {
    const operation = active.get();
    if (operation?.kind === "marquee" && (pointerId === undefined || operation.region.pointerId === pointerId)) active.set(null);
  }

  return { start, move, finish, cancel };
}
