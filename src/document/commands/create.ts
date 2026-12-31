import { Result } from "@praha/byethrow";

import { collectNodes } from "@/document/documentNodes.ts";
import { vectorPathIssue } from "@/document/vectorPath.ts";
import { type Color, DEFAULT_FRAME_STYLE, DEFAULT_ICON_LIBRARY, DEFAULT_ICON_STYLE, DEFAULT_IMAGE_STYLE, DEFAULT_LAYOUT_ALIGNMENT, DEFAULT_LAYOUT_GAP, DEFAULT_LAYOUT_JUSTIFY, DEFAULT_LAYOUT_MODE, DEFAULT_LAYOUT_PADDING, DEFAULT_PATH_FILL_RULE, DEFAULT_PATH_STYLE, DEFAULT_RECTANGLE_STYLE, DEFAULT_TEXT_STYLE, type Document, type DocumentNode, type Geometry, type IconLibrary, IMAGE_SOURCE_PATTERN, MAX_IMAGE_SOURCE_LENGTH, newNodeAttributes, type PathFillRule, type VectorPathCommand } from "@/document/types.ts";
import { findNode, updateNode } from "@/document/commands/tree.ts";
import { iconIssue, iconStyleIssue, validateGeometry, validateName } from "@/document/commands/validation.ts";
import { numberedName, uniqueId, usedNodeIds } from "@/document/commands/naming.ts";
import { pageIssue, placedOnPage } from "@/document/pages.ts";

/** `page` は最上位に置くページで、省くと先頭のページ。 */
export type AddNodeInput = Geometry & { parentId?: string; page?: string; name?: string } & (
  | { type: "frame" | "rectangle" | "ellipse" }
  | { type: "text"; content?: string }
  | { type: "image"; source: string }
  | { type: "path"; commands: VectorPathCommand[]; fillRule?: PathFillRule }
  | { type: "icon"; icon: string; library?: IconLibrary; color?: Color; strokeWidth?: number }
  | { type: "note"; content?: string; exportable?: boolean }
);

export function createDocument(): Document {
  return { version: 1, children: [], palette: [], spacing: [], components: [] };
}

// インスタンスは createInstance で作る。
const BASE_NAMES: Record<Exclude<DocumentNode["type"], "instance">, string> = {
  frame: "フレーム", rectangle: "矩形", ellipse: "楕円", text: "テキスト", image: "画像", path: "パス", icon: "アイコン", note: "メモ",
};

function contentIssue(content: unknown): string | null {
  return content === undefined || typeof content === "string" ? null : "本文は文字列で指定してください";
}

/** 種類ごとの指定が正しくなければ、その理由を返す。 */
function inputIssue(document: Document, input: AddNodeInput): string | null {
  switch (input.type) {
    case "frame": case "rectangle": case "ellipse": return null;
    case "text": case "note": return contentIssue(input.content);
    case "image": return typeof input.source !== "string" || input.source.length > MAX_IMAGE_SOURCE_LENGTH || !IMAGE_SOURCE_PATTERN.test(input.source) ? "画像データが不正です" : null;
    case "path": return vectorPathIssue(input.commands, input.fillRule ?? DEFAULT_PATH_FILL_RULE);
    case "icon": return iconIssue(input.library ?? DEFAULT_ICON_LIBRARY, input.icon) ?? iconStyleIssue(document, input.color, input.strokeWidth);
  }
}

function newNode(input: AddNodeInput, id: string, name: string): DocumentNode {
  const common = { id, name, x: input.x, y: input.y, width: input.width, height: input.height, ...newNodeAttributes() };
  switch (input.type) {
    case "frame": return { ...common, type: "frame", style: structuredClone(DEFAULT_FRAME_STYLE), clipContent: true,
      layoutMode: DEFAULT_LAYOUT_MODE, padding: { ...DEFAULT_LAYOUT_PADDING }, gap: DEFAULT_LAYOUT_GAP, layoutWrap: false, alignItems: DEFAULT_LAYOUT_ALIGNMENT, justifyContent: DEFAULT_LAYOUT_JUSTIFY, children: [] };
    case "rectangle": return { ...common, type: "rectangle", isMask: false, style: structuredClone(DEFAULT_RECTANGLE_STYLE) };
    case "ellipse": return { ...common, type: "ellipse", isMask: false, style: { fill: DEFAULT_RECTANGLE_STYLE.fill, stroke: structuredClone(DEFAULT_RECTANGLE_STYLE.stroke) } };
    case "text": return { ...common, type: "text", content: input.content ?? "テキスト", style: { ...DEFAULT_TEXT_STYLE } };
    case "image": return { ...common, type: "image", source: input.source, style: structuredClone(DEFAULT_IMAGE_STYLE) };
    case "path": return { ...common, type: "path", commands: structuredClone(input.commands), fillRule: input.fillRule ?? DEFAULT_PATH_FILL_RULE, style: structuredClone(DEFAULT_PATH_STYLE) };
    case "icon": return { ...common, type: "icon", library: input.library ?? DEFAULT_ICON_LIBRARY, icon: input.icon,
      style: { color: input.color ?? DEFAULT_ICON_STYLE.color, strokeWidth: input.strokeWidth ?? DEFAULT_ICON_STYLE.strokeWidth } };
    // 高さは本文に合わせる。格納する高さは、本文を測れないときの代わり。
    case "note": return { ...common, type: "note", heightConstraint: { mode: "hug" }, content: input.content ?? "", exportable: input.exportable ?? false };
  }
}

export function addNode(
  document: Document,
  input: AddNodeInput,
): Result.Result<{ document: Document; node: DocumentNode }, Error> {
  const geometryResult = validateGeometry(input);
  if (Result.isFailure(geometryResult)) return geometryResult;
  const parent = input.parentId === undefined ? undefined : findNode(document, input.parentId);
  if (input.parentId !== undefined && parent?.type !== "frame") {
    return Result.fail(new Error(`親フレームが見つかりません: ${input.parentId}`));
  }
  if (input.page !== undefined && input.parentId !== undefined) return Result.fail(new Error("ページは最上位に置くときだけ指定できます"));
  const placeIssue = pageIssue(document, input.page);
  if (placeIssue) return Result.fail(new Error(placeIssue));
  if (input.type === "note" && input.parentId !== undefined) return Result.fail(new Error("メモは文書の最上位にだけ置けます"));

  const name = input.name ?? numberedName(BASE_NAMES[input.type], collectNodes(document.children).map((node) => node.name));
  const nameResult = validateName(name);
  if (Result.isFailure(nameResult)) return nameResult;
  const issue = inputIssue(document, input);
  if (issue) return Result.fail(new Error(issue));

  const node = newNode(input, uniqueId("nd_", usedNodeIds(document)), name);
  if (parent === undefined) {
    const placed = placedOnPage(document, node, input.page);
    return Result.succeed({ document: { ...document, children: [...document.children, placed] }, node: placed });
  }
  const updated = updateNode(document, parent.id, (current) =>
    current.type === "frame" ? { ...current, children: [...current.children, node] } : current,
  );
  if (Result.isFailure(updated)) return updated;
  return Result.succeed({ document: updated.value, node });
}
