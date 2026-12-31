import type { DocumentNode, EllipseNode, FrameNode, PathNode, RectangleNode } from "@/document/types.ts";

/** 塗りの形があり、背景をぼかせる要素。 */
export type BackdropNode = FrameNode | RectangleNode | EllipseNode | PathNode;

export function canBlurBackdrop(node: DocumentNode): node is BackdropNode {
  return node.type === "frame" || node.type === "rectangle" || node.type === "ellipse" || node.type === "path";
}

/** 自身か、表示している子孫が背景をぼかすか。 */
export function blursBackdrop(node: DocumentNode): boolean {
  if (!node.visible) return false;
  return (canBlurBackdrop(node) && node.backdropBlur !== undefined) || (node.type === "frame" && node.children.some(blursBackdrop));
}
