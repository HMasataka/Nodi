import { marqueeTargets } from "../../src/pages/editor/geometry.ts";
import type { Document, Geometry } from "../../src/document/types.ts";

/** 範囲 `bounds` を左上から右下へドラッグしたときに選ばれる要素の ID。 */
export function nodesInMarquee(document: Document, bounds: Geometry): string[] {
  return marqueeTargets(document, { start: { x: bounds.x, y: bounds.y }, end: { x: bounds.x + bounds.width, y: bounds.y + bounds.height } }).map(({ id }) => id);
}
