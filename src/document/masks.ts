import { nodeTransform } from "@/document/transform.ts";
import { DEFAULT_PATH_FILL_RULE, type DocumentNode, type EllipseNode, type FrameNode, type PathFillRule, type PathNode, type RectangleNode, type TextNode } from "@/document/types.ts";
import { ellipsePath, type PathCommand, roundedRectPath, scaledCommands, transformPath } from "@/document/shapePath.ts";

export type MaskNode = RectangleNode | EllipseNode | PathNode | TextNode;
/** 1つのパスで切り抜けるマスク。 */
type ShapeMask = Exclude<MaskNode, TextNode>;
export interface MaskGroup { mask: MaskNode | null; children: DocumentNode[] }

// 描画・PNG 書き出し・当たり判定はこの分け方を共有する。隠した要素はどの組にも入れず、隠したマスクは切り抜かない。
export function maskGroups(nodes: DocumentNode[]): MaskGroup[] {
  const groups: MaskGroup[] = [];
  let mask: MaskNode | null = null;
  let children: DocumentNode[] = [];
  for (const node of nodes) {
    if (!node.visible) continue;
    if (isMaskable(node) && node.isMask) {
      if (children.length > 0 || mask) groups.push({ mask, children });
      mask = node;
      children = [];
    } else children.push(node);
  }
  if (children.length > 0 || mask) groups.push({ mask, children });
  return groups;
}

export function isMaskable(node: DocumentNode): node is MaskNode {
  return node.type === "rectangle" || node.type === "ellipse" || node.type === "path" || node.type === "text";
}

/** 直下に、下の色と混ぜて描く要素があるか。あれば、フレームを1枚にまとめて描いてから外側に重ねる。 */
export function hasBlendedChild(frame: FrameNode): boolean {
  return frame.children.some((child) => child.visible && child.blendMode !== undefined);
}

/** 要素の左上から見た、マスクや背景ぼかしの形。 */
export function maskOutline(mask: ShapeMask | FrameNode): PathCommand[] {
  switch (mask.type) {
    case "frame":
    case "rectangle": return roundedRectPath(0, 0, mask.width, mask.height, mask.style.cornerRadii);
    case "ellipse": return ellipsePath(mask.width / 2, mask.height / 2, mask.width / 2, mask.height / 2);
    case "path": return scaledCommands(mask);
  }
}

/** 親の座標での、マスクの形。 */
export function maskPath(mask: ShapeMask): PathCommand[] {
  return transformPath(maskOutline(mask), nodeTransform(mask));
}

export function maskRule(mask: ShapeMask | FrameNode): PathFillRule {
  return mask.type === "path" ? mask.fillRule : DEFAULT_PATH_FILL_RULE;
}

/** 切り抜きに使う文字。形だけを使うので、色・線・装飾の背景を外して黒で塗る。 */
export function maskText({ style, marks, ...mask }: TextNode): TextNode {
  return { ...mask, shadows: [], style: { ...style, color: "#000000", stroke: null },
    marks: marks?.map(({ color: _color, underline: _underline, strikethrough: _strikethrough, code, ...mark }) => ({ fontFamily: code ? "monospace" : undefined, ...mark })) };
}
