import { maskGroups } from "@/document/masks.ts";
import { OVERRIDE_PATH_SEPARATOR } from "@/document/overridePath.ts";
import { composeTransform, cornersAabb, IDENTITY_TRANSFORM, nodeTransform, type Transform, transformedCorners } from "@/document/transform.ts";
import type { Document, DocumentNode, Geometry } from "@/document/types.ts";

export interface LocatedNode { node: DocumentNode; absolute: Geometry; parent: Transform; world: Transform }
export interface VisibleNode extends LocatedNode { visible: Geometry }

export function sameGeometry(first: Geometry, second: Geometry): boolean {
  return first.x === second.x && first.y === second.y && first.width === second.width && first.height === second.height;
}

type VisitDecision = "stop" | "skipChildren" | void;

export function walkLocatedNodes(document: Document, visit: (entry: LocatedNode) => VisitDecision): void {
  function walk(nodes: DocumentNode[], parent: Transform): boolean {
    for (const node of nodes) {
      const world = composeTransform(parent, nodeTransform(node));
      const { x, y, width, height } = cornersAabb(transformedCorners(world, node.width, node.height));
      const decision = visit({ node, absolute: { x, y, width, height }, parent, world });
      if (decision === "stop") return true;
      if (node.type === "frame" && decision !== "skipChildren" && walk(node.children, world)) return true;
    }
    return false;
  }
  walk(document.children, IDENTITY_TRANSFORM);
}

export function listLocatedNodes(document: Document): LocatedNode[] {
  const located: LocatedNode[] = [];
  walkLocatedNodes(document, (entry) => { located.push(entry); });
  return located;
}

export function absoluteGeometry(document: Document, id: string): Geometry | null {
  let found: Geometry | null = null;
  walkLocatedNodes(document, ({ node, absolute }) => {
    if (node.id === id) { found = absolute; return "stop"; }
  });
  return found;
}

export function locateSelection(document: Document, ids: Set<string>): LocatedNode[] {
  const located: LocatedNode[] = [];
  walkLocatedNodes(document, (entry) => {
    if (ids.has(entry.node.id)) {
      located.push(entry);
      return "skipChildren";
    }
  });
  return located;
}

/** 2つの範囲の重なり。`first` が undefined なら制限なし、null なら何も見えない範囲とする。重ならなければ null。 */
export function intersection(first: Geometry | undefined | null, second: Geometry): Geometry | null {
  if (first === null) return null;
  if (first === undefined) return second;
  const x = Math.max(first.x, second.x);
  const y = Math.max(first.y, second.y);
  const width = Math.min(first.x + first.width, second.x + second.width) - x;
  const height = Math.min(first.y + first.height, second.y + second.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

export function walkVisibleNodes(document: Document, visit: (entry: VisibleNode) => VisitDecision): void {
  let stopped = false;
  function walk(nodes: DocumentNode[], parent: Transform, clip: Geometry | undefined | null): void {
    for (const group of maskGroups(nodes)) {
      if (stopped) return;
      const mask = group.mask;
      const maskWorld = mask ? composeTransform(parent, nodeTransform(mask)) : null;
      const maskBounds = mask && maskWorld ? cornersAabb(transformedCorners(maskWorld, mask.width, mask.height)) : null;
      const groupClip = maskBounds ? intersection(clip, maskBounds) : clip;
      for (const node of group.children) {
        const world = composeTransform(parent, nodeTransform(node));
        const { x, y, width, height } = cornersAabb(transformedCorners(world, node.width, node.height));
        const absolute = { x, y, width, height };
        const visible = intersection(groupClip, absolute);
        const decision = visible ? visit({ node, absolute, visible, parent, world }) : undefined;
        if (decision === "stop") { stopped = true; return; }
        if (node.type === "frame" && decision !== "skipChildren") {
          const childClip = node.clipContent ? intersection(groupClip, absolute) : groupClip;
          if (childClip !== null) walk(node.children, world, childClip);
        }
      }
    }
  }
  walk(document.children, IDENTITY_TRANSFORM, undefined);
}

/**
 * 解決済み（インスタンスと自動レイアウトを解決した）文書で、インスタンスの中の要素の文書基準の範囲。
 * `childKey` は定義の要素の ID で、入れ子のインスタンスの中は「入れ子のインスタンスID/子のID」と書く。見つからなければ null。
 */
export function instanceChildGeometry(resolved: Document, instanceId: string, childKey: string): Geometry | null {
  const path = childKey.split(OVERRIDE_PATH_SEPARATOR);
  function search(nodes: DocumentNode[], parent: Transform, index: number): Geometry | null {
    for (const node of nodes) {
      const world = composeTransform(parent, nodeTransform(node));
      if (node.id === path[index]) {
        if (index === path.length - 1) { const { x, y, width, height } = cornersAabb(transformedCorners(world, node.width, node.height)); return { x, y, width, height }; }
        if (node.type === "frame") { const found = search(node.children, world, index + 1); if (found) return found; }
        continue;
      }
      if (node.type === "frame") { const found = search(node.children, world, index); if (found) return found; }
    }
    return null;
  }
  let found: Geometry | null = null;
  walkLocatedNodes(resolved, ({ node, world }) => {
    if (node.id !== instanceId) return;
    found = node.type === "frame" ? search(node.children, world, 0) : null;
    return "stop";
  });
  return found;
}
