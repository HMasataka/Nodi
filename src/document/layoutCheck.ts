import { collectNodes } from "@/document/documentNodes.ts";
import { intersection } from "@/document/geometry.ts";
import type { LayoutMeasure } from "@/document/layout.ts";
import { maskGroups } from "@/document/masks.ts";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { resolveDocumentLayout } from "@/document/layout.ts";
import { Result } from "@praha/byethrow";
import { composeTransform, cornersAabb, IDENTITY_TRANSFORM, nodeTransform, type Transform, transformedCorners } from "@/document/transform.ts";
import type { Document, DocumentNode, FrameNode, Geometry, TextNode } from "@/document/types.ts";
import { TEXT_PADDING, verticalAlignOffset } from "@/document/textLayout.ts";

/** 検査で見つけた要素。`id` は、インスタンスの中の要素では「インスタンスの ID/上書きのキー」になる。 */
export interface CheckedElement { id: string; name: string }
/** 辺ごとにはみ出した量（px）。はみ出していない辺は 0。 */
export interface Overflow { top: number; right: number; bottom: number; left: number }
export interface LayoutCheck {
  /** 文字が自分の枠に収まらず、切れて描かれるテキスト。 */
  clippedTexts: (CheckedElement & { hiddenWidth: number; hiddenHeight: number })[];
  /** 親のフレームからはみ出した要素。 */
  overflows: (CheckedElement & { parentId: string; overflow: Overflow })[];
  /** 文字のある範囲が重なったテキストの組。 */
  overlappingTexts: { first: CheckedElement; second: CheckedElement; width: number; height: number }[];
}

/** これ以下の差は、計測と配置の端数として扱う。 */
const TOLERANCE = 0.5;

interface PlacedText extends CheckedElement { bounds: Geometry; containers: string[] }

const round = (value: number) => Math.round(value * 100) / 100;
const boundsOf = (transform: Transform, area: Geometry): Geometry => {
  const { x, y, width, height } = cornersAabb(transformedCorners(composeTransform(transform, { ...IDENTITY_TRANSFORM, e: area.x, f: area.y }), area.width, area.height));
  return { x, y, width, height };
};

/** 文字を描く範囲（要素の左上が原点）と、枠に入らず切れる量。 */
function measuredText(node: TextNode, measure: LayoutMeasure) {
  const size = measure(node, node.width);
  const width = Math.min(size.width, node.width);
  const height = Math.min(size.height, node.height);
  const vertical = node.style.writingMode === "vertical";
  const spare = vertical ? node.height - height : node.width - width;
  const before = verticalAlignOffset(node.style.verticalAlign, vertical ? node.width - width : node.height - height);
  const offset = { left: 0, justify: 0, "justify-all": 0, center: spare / 2, right: spare }[node.style.textAlign];
  return {
    // 縦書きは右から左へ並ぶ。
    area: { x: (vertical ? node.width - width - before : offset) + TEXT_PADDING, y: (vertical ? offset : before) + TEXT_PADDING,
      width: Math.max(0, width - TEXT_PADDING * 2), height: Math.max(0, height - TEXT_PADDING * 2) },
    // 端の余白まで使って描けるので、余白の分は切れたと数えない。
    hiddenWidth: Math.max(0, size.width - TEXT_PADDING - node.width),
    hiddenHeight: Math.max(0, size.height - TEXT_PADDING - node.height),
  };
}

/**
 * フレームの中の、文字の切れ・親のフレームからのはみ出し・文字同士の重なりを調べる。隠した要素は調べない。
 * `ignoreIds` の要素は、はみ出しと、その要素の中の文字とほかの文字との重なりを報告しない。中の文字の切れは報告する。
 */
export function checkLayout(document: Document, frameId: string, measure: LayoutMeasure, ignoreIds: readonly string[] = []): Result.Result<LayoutCheck, Error> {
  const documentIds = new Set(collectNodes(document.children).map((node) => node.id));
  // 解決後の ID は外側のインスタンスから続く。slot に入れた要素は文書の要素なので、そこから後ろだけにする。
  const elementId = (id: string) => {
    const path = id.split("/").filter(Boolean);
    let start = path.length - 1;
    while (start > 0 && !documentIds.has(path[start])) start--;
    return path.slice(start).join("/");
  };
  const nodes = collectNodes(resolveDocumentLayout(resolveDocumentInstances(document, new Map()), { measure }).children);
  const frame = nodes.find((node): node is FrameNode => node.type === "frame" && elementId(node.id) === frameId);
  if (!frame) return Result.fail(new Error(`フレームが見つかりません: ${frameId}`));
  const known = new Set(nodes.map((node) => elementId(node.id)));
  const missing = ignoreIds.find((id) => !known.has(id));
  if (missing !== undefined) return Result.fail(new Error(`要素が見つかりません: ${missing}`));
  const ignored = new Set(ignoreIds);
  const check: LayoutCheck = { clippedTexts: [], overflows: [], overlappingTexts: [] };
  const texts: PlacedText[] = [];

  function visit(node: DocumentNode, parent: FrameNode, world: Transform, mask: Geometry | undefined, clip: Geometry | undefined, outer: string[]) {
    const element = { id: elementId(node.id), name: node.name };
    const containers = ignored.has(element.id) ? [...outer, element.id] : outer;
    const text = node.type === "text" && node.content.trim() !== "" ? measuredText(node, measure) : undefined;
    if (text && (text.hiddenWidth > TOLERANCE || text.hiddenHeight > TOLERANCE)) {
      check.clippedTexts.push({ ...element, hiddenWidth: round(text.hiddenWidth), hiddenHeight: round(text.hiddenHeight) });
    }
    const area = text?.area ?? { x: 0, y: 0, width: node.width, height: node.height };
    const local = intersection(mask, boundsOf(nodeTransform(node), area));
    if (local && !ignored.has(element.id)) {
      const overflow = { top: -local.y, right: local.x + local.width - parent.width, bottom: local.y + local.height - parent.height, left: -local.x };
      const sides = Object.entries(overflow).map(([side, amount]) => [side, amount > TOLERANCE ? round(amount) : 0] as const);
      if (sides.some(([, amount]) => amount > 0)) check.overflows.push({ ...element, parentId: elementId(parent.id), overflow: Object.fromEntries(sides) as unknown as Overflow });
    }
    const transform = composeTransform(world, nodeTransform(node));
    if (text) {
      const bounds = intersection(clip, boundsOf(transform, area));
      if (bounds) texts.push({ ...element, bounds, containers });
    }
    if (node.type === "frame") visitChildren(node, transform, clip, containers);
  }
  function visitChildren(parent: FrameNode, world: Transform, clip: Geometry | undefined, containers: string[]) {
    const inside = parent.clipContent ? intersection(clip, boundsOf(world, { x: 0, y: 0, width: parent.width, height: parent.height })) : clip;
    if (inside === null) return;
    for (const { mask, children } of maskGroups(parent.children)) {
      const area = mask && { x: 0, y: 0, width: mask.width, height: mask.height };
      const visible = mask && area ? intersection(inside, boundsOf(composeTransform(world, nodeTransform(mask)), area)) : inside;
      if (visible === null) continue;
      for (const child of children) visit(child, parent, world, mask && area ? boundsOf(nodeTransform(mask), area) : undefined, visible, containers);
    }
  }
  visitChildren(frame, IDENTITY_TRANSFORM, undefined, []);

  texts.forEach((first, index) => {
    for (const second of texts.slice(index + 1)) {
      const overlap = intersection(first.bounds, second.bounds);
      if (!overlap || overlap.width <= TOLERANCE || overlap.height <= TOLERANCE) continue;
      // 除く要素の内と外の重なりだけを飛ばす。どちらも同じ要素の中にあれば、その中での重なりとして報告する。
      if (first.containers.join() !== second.containers.join()) continue;
      check.overlappingTexts.push({ first: { id: first.id, name: first.name }, second: { id: second.id, name: second.name }, width: round(overlap.width), height: round(overlap.height) });
    }
  });
  return Result.succeed(check);
}
