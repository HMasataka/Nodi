import { Result } from "@praha/byethrow";

import { collectNodes } from "@/document/documentNodes.ts";
import { vectorPathIssue } from "@/document/vectorPath.ts";
import { type Color, DEFAULT_FRAME_STYLE, DEFAULT_ICON_LIBRARY, DEFAULT_ICON_STYLE, DEFAULT_IMAGE_STYLE, DEFAULT_LAYOUT_PADDING, DEFAULT_RECTANGLE_STYLE, DEFAULT_TEXT_STYLE, type Document, type DocumentNode, type Geometry, type IconLibrary, IMAGE_SOURCE_PATTERN, MAX_IMAGE_SOURCE_LENGTH, type PathFillRule, type VectorPathCommand } from "@/document/types.ts";
import { findNode, updateNode } from "@/document/commands/tree.ts";
import { iconIssue, iconStyleIssue, validateGeometry, validateName } from "@/document/commands/validation.ts";

export type AddNodeInput = Geometry & { parentId?: string; name?: string } & (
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

export function addNode(
  document: Document,
  input: AddNodeInput,
): Result.Result<{ document: Document; node: DocumentNode }, Error> {
  const geometryResult = validateGeometry(input);
  if (Result.isFailure(geometryResult)) return geometryResult;
  const existing = collectNodes(document.children);
  const parent = input.parentId === undefined ? undefined : findNode(document, input.parentId);
  if (input.parentId !== undefined && parent?.type !== "frame") {
    return Result.fail(new Error(`親フレームが見つかりません: ${input.parentId}`));
  }
  if (input.type === "note" && input.parentId !== undefined) return Result.fail(new Error("メモは文書の最上位にだけ置けます"));

  const baseName = input.type === "frame" ? "フレーム" : input.type === "text" ? "テキスト" : input.type === "ellipse" ? "楕円" : input.type === "image" ? "画像" : input.type === "path" ? "パス" : input.type === "icon" ? "アイコン" : input.type === "note" ? "メモ" : "矩形";
  const names = new Set(existing.map((node) => node.name));
  let number = 1;
  while (names.has(`${baseName} ${number}`)) number++;
  const name = input.name ?? `${baseName} ${number}`;
  const nameResult = validateName(name);
  if (Result.isFailure(nameResult)) return nameResult;
  if ((input.type === "text" || input.type === "note") && input.content !== undefined && typeof input.content !== "string") {
    return Result.fail(new Error("本文は文字列で指定してください"));
  }
  if (input.type === "image" && (typeof input.source !== "string" || input.source.length > MAX_IMAGE_SOURCE_LENGTH || !IMAGE_SOURCE_PATTERN.test(input.source))) {
    return Result.fail(new Error("画像データが不正です"));
  }
  if (input.type === "path") {
    const issue = vectorPathIssue(input.commands, input.fillRule ?? "nonzero");
    if (issue) return Result.fail(new Error(issue));
  }
  if (input.type === "icon") {
    const issue = iconIssue(input.library ?? DEFAULT_ICON_LIBRARY, input.icon) ?? iconStyleIssue(document, input.color, input.strokeWidth);
    if (issue) return Result.fail(new Error(issue));
  }

  const ids = new Set(existing.map((node) => node.id));
  let id: string;
  do {
    id = `nd_${crypto.randomUUID()}`;
  } while (ids.has(id));

  const geometry = { x: input.x, y: input.y, width: input.width, height: input.height, rotation: 0, visible: true, opacity: 1, shadows: [], blur: 0,
    widthConstraint: { mode: "fixed" as const }, heightConstraint: { mode: "fixed" as const }, animations: [] };
  const node: DocumentNode = input.type === "frame"
    ? { id, name, type: "frame", ...geometry, style: structuredClone(DEFAULT_FRAME_STYLE), clipContent: true,
      layoutMode: "none" as const, padding: { ...DEFAULT_LAYOUT_PADDING }, gap: 0, alignItems: "start" as const, justifyContent: "start" as const, children: [] }
    : input.type === "text"
      ? { id, name, type: "text", ...geometry, content: input.content ?? "テキスト", style: { ...DEFAULT_TEXT_STYLE } }
      : input.type === "image"
        ? { id, name, type: "image", ...geometry, source: input.source, style: structuredClone(DEFAULT_IMAGE_STYLE) }
      : input.type === "path"
        ? { id, name, type: "path", ...geometry, commands: structuredClone(input.commands), fillRule: input.fillRule ?? "nonzero",
          style: { fill: null, stroke: { color: "#24383a", width: 2 } } }
      : input.type === "icon"
        ? { id, name, type: "icon", ...geometry, library: input.library ?? DEFAULT_ICON_LIBRARY, icon: input.icon,
          style: { color: input.color ?? DEFAULT_ICON_STYLE.color, strokeWidth: input.strokeWidth ?? DEFAULT_ICON_STYLE.strokeWidth } }
      : input.type === "note"
        // 高さは本文に合わせる。格納する高さは、本文を測れないときの代わり。
        ? { id, name, type: "note", ...geometry, heightConstraint: { mode: "hug" as const }, content: input.content ?? "", exportable: input.exportable ?? false }
      : input.type === "ellipse"
        ? { id, name, type: "ellipse", ...geometry, isMask: false, style: { fill: DEFAULT_RECTANGLE_STYLE.fill, stroke: structuredClone(DEFAULT_RECTANGLE_STYLE.stroke) } }
        : { id, name, type: "rectangle", ...geometry, isMask: false, style: structuredClone(DEFAULT_RECTANGLE_STYLE) };

  if (parent === undefined) {
    return Result.succeed({ document: { ...document, children: [...document.children, node] }, node });
  }
  const updated = updateNode(document, parent.id, (current) =>
    current.type === "frame" ? { ...current, children: [...current.children, node] } : current,
  );
  if (Result.isFailure(updated)) return updated;
  return Result.succeed({ document: updated.value, node });
}
