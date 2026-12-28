import type { CanvasOperation, DrawTool, PenState } from "@/pages/editor/types.ts";

type StartConditions = { active: CanvasOperation | null; tool: DrawTool; button: number; spacePressed: boolean };

function matchesTool(kind: Exclude<CanvasOperation["kind"], "pan">, tool: DrawTool): boolean {
  switch (kind) {
    case "pen": return tool === "path";
    case "draw": return tool !== "path" && tool !== "select";
    case "drag":
    case "pathPoint":
    case "marquee": return tool === "select";
  }
}

/** `kind` の操作を今始めてよいか。ほかの操作の途中では始めない。ペンの途中の表示の移動だけは、描きかけを預かって始める。 */
export function canStartOperation(kind: CanvasOperation["kind"], { active, tool, button, spacePressed }: StartConditions): boolean {
  if (kind === "pan") return (active === null || active.kind === "pen") && (button === 1 || spacePressed);
  return active === null && button === 0 && !spacePressed && matchesTool(kind, tool);
}

/** 要素かパスの点を動かしている途中か。 */
export function isDragging(active: CanvasOperation | null): boolean {
  return active?.kind === "drag" || active?.kind === "pathPoint";
}

/** 表示の位置と倍率を変えられない途中か。 */
export function locksCamera(active: CanvasOperation | null): boolean {
  return isDragging(active) || active?.kind === "pan";
}

/** ペンの描きかけ。表示の移動が預かっているものも含む。 */
export function penDraft(active: CanvasOperation | null): PenState | null {
  return active?.kind === "pen" || active?.kind === "pan" ? active.pen : null;
}

/** ペンの描きかけを取り除いた操作。表示の移動は続ける。 */
export function withoutPenDraft(active: CanvasOperation | null): CanvasOperation | null {
  if (active?.kind === "pen") return null;
  return active?.kind === "pan" ? { ...active, pen: null } : active;
}
