import { Result } from "@praha/byethrow";

import { knownFontFamily } from "@/document/fonts.ts";
import { strokeDashIssue } from "@/document/strokeDash.ts";
import { validFill } from "@/document/fill.ts";
import { vectorPathIssue } from "@/document/vectorPath.ts";
import { withoutVariableRefs } from "@/document/variables.ts";
import { type Border, type CornerRadii, type Document, type DocumentNode, type FrameStyle, type ImageFilters, type ImageStylePatch, type PathFillRule, type RectangleStyle, STROKE_CAPS, STROKE_JOINS, TEXT_FONT_FAMILIES, type TextMark, type TextMarkRangeEdit, type TextStyle, type VariableTarget, type VectorPathCommand } from "@/document/types.ts";
import { canonicalStroke, hasStrokeShape } from "@/document/stroke.ts";
import { findNode, updateNode } from "@/document/commands/tree.ts";
import { paletteReferenceIssue, validColor } from "@/document/colorRef.ts";
import { patchTextMarks, remapTextMarks, textMarkIssue, textMarkPatchIssue } from "@/document/textMarks.ts";

function sameValue(current: unknown, next: unknown): boolean {
  if (Object.is(current, next)) return true;
  if (current === null || next === null || typeof current !== "object" || typeof next !== "object") return false;
  const entries = Object.entries(next);
  return entries.length === Object.keys(current).length && entries.every(([key, value]) => sameValue((current as Record<string, unknown>)[key], value));
}

function matchesPatch(current: object, patch: object): boolean {
  return Object.entries(patch).every(([key, value]) => {
    if (value === undefined) return true;
    const previous = (current as Record<string, unknown>)[key];
    if (key === "filters" && value && typeof value === "object" && previous && typeof previous === "object") {
      return Object.entries(value).every(([field, next]) => sameValue((previous as Record<string, unknown>)[field], next));
    }
    return sameValue(previous, value);
  });
}

// 変数を参照している属性を直接変えたら、その参照を外す（変えた値が描画で変数の値に戻らないように）。
function detachEdited(before: DocumentNode, after: DocumentNode): DocumentNode {
  if (before === after || !after.variableRefs) return after;
  const style = (node: DocumentNode) => "style" in node ? node.style as unknown as Record<string, unknown> : {};
  const [previous, next] = [style(before), style(after)];
  const changed: VariableTarget[] = [];
  if (!sameValue(previous.cornerRadii, next.cornerRadii)) changed.push("cornerRadius");
  const width = (value: unknown) => value && typeof value === "object" ? (value as { width?: number }).width : null;
  if (width(previous.stroke) !== width(next.stroke)) changed.push("strokeWidth");
  if (previous.fontSize !== next.fontSize) changed.push("fontSize");
  if (previous.fontFamily !== next.fontFamily || previous.fontWeight !== next.fontWeight) changed.push("font");
  return withoutVariableRefs(after, changed);
}

export function setNodeStyle(
  document: Document,
  id: string,
  patch: Partial<RectangleStyle>,
): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || (node.type !== "rectangle" && node.type !== "ellipse" && node.type !== "path")) return Result.fail(new Error(`図形が見つかりません: ${id}`));
  if (node.type !== "rectangle" && (patch.cornerRadii !== undefined || patch.border !== undefined)) return Result.fail(new Error("楕円やパスに角丸や辺線は設定できません"));
  if (node.type !== "path" && hasStrokeShape(patch.stroke)) return Result.fail(new Error(STROKE_SHAPE_ERROR));
  const issue = boxStyleIssue(patch) ?? paletteReferenceIssue(document, patch);
  if (issue) return Result.fail(new Error(issue));
  if (node.type === "rectangle" && borderCornerIssue({ ...node.style, ...patch })) return Result.fail(new Error("辺線と角丸は併用できません"));
  const style = boxStylePatch(patch);
  return updateNode(document, id, (current) => detachEdited(current, ((current: DocumentNode): DocumentNode => {
    if (current.type === "rectangle") return matchesPatch(current.style, style) ? current : { ...current, style: { ...current.style, ...style } };
    if (current.type === "ellipse") return matchesPatch(current.style, style) ? current : { ...current, style: { ...current.style, ...style } };
    if (current.type === "path") return matchesPatch(current.style, style) ? current : { ...current, style: { ...current.style, ...style } };
    return current;
  })(current)));
}

export function setPath(document: Document, id: string, patch: { commands?: VectorPathCommand[]; fillRule?: PathFillRule }): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "path") return Result.fail(new Error(`パスが見つかりません: ${id}`));
  if (Object.keys(patch).some((key) => !["commands", "fillRule"].includes(key)) || Object.keys(patch).length === 0) return Result.fail(new Error("変更するパスを指定してください"));
  const commands = patch.commands ?? node.commands;
  const fillRule = patch.fillRule ?? node.fillRule;
  const issue = vectorPathIssue(commands, fillRule);
  if (issue) return Result.fail(new Error(issue));
  return updateNode(document, id, (current) => current.type === "path" && (!sameValue(current.commands, commands) || current.fillRule !== fillRule)
    ? { ...current, commands: structuredClone(commands), fillRule } : current);
}

const STROKE_SHAPE_ERROR = "線の端と角はパスの線だけに設定できます";
const STROKE_KEYS = ["color", "width", "dash", "cap", "join"];

function boxStyleIssue(patch: Partial<RectangleStyle>): string | undefined {
  if (Object.keys(patch).some((key) => !["fill", "stroke", "cornerRadii", "border"].includes(key))) return "未知のスタイル項目です";
  if (patch.fill !== undefined && !validFill(patch.fill)) return "塗りの色またはグラデーションが不正です";
  if (patch.stroke !== undefined && patch.stroke !== null &&
    (typeof patch.stroke !== "object" || Object.keys(patch.stroke).some((key) => !STROKE_KEYS.includes(key)) || !validColor(patch.stroke.color) || !Number.isFinite(patch.stroke.width) || patch.stroke.width < 0)) return "線の色と幅が不正です";
  if (patch.stroke && ((patch.stroke.cap !== undefined && !STROKE_CAPS.includes(patch.stroke.cap)) || (patch.stroke.join !== undefined && !STROKE_JOINS.includes(patch.stroke.join)))) return "線の端と角の指定が不正です";
  if (patch.stroke && patch.stroke.dash !== undefined) {
    const issue = strokeDashIssue(patch.stroke.dash);
    if (issue) return issue;
  }
  if (patch.cornerRadii !== undefined && cornerRadiiIssue(patch.cornerRadii)) return "角丸は 0 以上の有限の数値で指定してください";
  if (patch.border !== undefined && (patch.border === null || typeof patch.border !== "object" || Array.isArray(patch.border) ||
    Object.entries(patch.border).some(([side, edge]) => !["top", "right", "bottom", "left"].includes(side) || !edge || typeof edge !== "object" ||
      Object.keys(edge).some((key) => !["color", "width"].includes(key)) || !validColor(edge.color) || !Number.isFinite(edge.width) || edge.width < 0))) return "辺線の色と幅が不正です";
}

function cornerRadiiIssue(radii: CornerRadii): boolean {
  return !radii || typeof radii !== "object" || Array.isArray(radii) ||
    Object.keys(radii).some((key) => !["topLeft", "topRight", "bottomRight", "bottomLeft"].includes(key)) ||
    ![radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft].every((value) => Number.isFinite(value) && value >= 0);
}

function borderCornerIssue(style: RectangleStyle): boolean {
  return Object.keys(style.border).length > 0 && Object.values(style.cornerRadii).some((value) => value !== 0);
}

function boxStylePatch(patch: Partial<RectangleStyle>): Partial<RectangleStyle> {
  return structuredClone({
    ...(patch.fill === undefined ? {} : { fill: patch.fill }),
    ...(patch.stroke === undefined ? {} : { stroke: canonicalStroke(patch.stroke) }),
    ...(patch.cornerRadii === undefined ? {} : { cornerRadii: patch.cornerRadii }),
    ...(patch.border === undefined ? {} : { border: patch.border }),
  });
}

export function setFrameStyle(document: Document, id: string, patch: Partial<FrameStyle>): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "frame") return Result.fail(new Error(`フレームが見つかりません: ${id}`));
  const { clipContent: clipping, ...style } = patch;
  if (hasStrokeShape(style.stroke)) return Result.fail(new Error(STROKE_SHAPE_ERROR));
  const issue = boxStyleIssue(style) ?? paletteReferenceIssue(document, style);
  if (issue) return Result.fail(new Error(issue));
  if (borderCornerIssue({ ...node.style, ...style })) return Result.fail(new Error("辺線と角丸は併用できません"));
  if (patch.clipContent !== undefined && typeof patch.clipContent !== "boolean") return Result.fail(new Error("はみ出し表示の設定が不正です"));
  const clipContent = clipping ?? node.clipContent;
  const stylePatch = boxStylePatch(style);
  return updateNode(document, id, (current) => detachEdited(current, ((current: DocumentNode): DocumentNode => current.type === "frame" && (clipContent !== current.clipContent || !matchesPatch(current.style, stylePatch))
    ? { ...current, style: { ...current.style, ...stylePatch }, clipContent } : current)(current)));
}

export function setBorder(document: Document, id: string, border: Border): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || (node.type !== "rectangle" && node.type !== "frame")) return Result.fail(new Error(`矩形またはフレームが見つかりません: ${id}`));
  return node.type === "frame" ? setFrameStyle(document, id, { border }) : setNodeStyle(document, id, { border });
}

export function setImageStyle(document: Document, id: string, patch: ImageStylePatch): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "image") return Result.fail(new Error(`画像が見つかりません: ${id}`));
  if (Object.keys(patch).some((key) => !["fit", "focalPoint", "cornerRadii", "filters"].includes(key))) return Result.fail(new Error("未知の画像スタイル項目です"));
  if (patch.fit !== undefined && !["cover", "contain", "fill"].includes(patch.fit)) return Result.fail(new Error("画像のフィットが不正です"));
  if (patch.cornerRadii !== undefined && cornerRadiiIssue(patch.cornerRadii)) return Result.fail(new Error("角丸は 0 以上の有限の数値で指定してください"));
  const point = patch.focalPoint;
  if (point !== undefined && (!point || typeof point !== "object" || Object.keys(point).some((key) => !["x", "y"].includes(key)) ||
    ![point.x, point.y].every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1))) {
    return Result.fail(new Error("焦点位置は 0 から 1 の有限値で指定してください"));
  }
  if (patch.filters !== undefined && (!patch.filters || typeof patch.filters !== "object" || Array.isArray(patch.filters) ||
    Object.entries(patch.filters).some(([key, value]) => !["brightness", "contrast", "saturate", "grayscale", "sepia", "hueRotate"].includes(key) ||
      typeof value !== "number" || !Number.isFinite(value) || (key !== "hueRotate" && value < 0) || (["grayscale", "sepia"].includes(key) && value > 1)))) {
    return Result.fail(new Error("画像フィルターの値が不正です"));
  }
  return updateNode(document, id, (current) => detachEdited(current, ((current: DocumentNode): DocumentNode => current.type === "image" && !matchesPatch(current.style, patch) ? { ...current, style: {
    ...current.style, ...(patch.fit === undefined ? {} : { fit: patch.fit }),
    ...(point === undefined ? {} : { focalPoint: { x: point.x, y: point.y } }),
    ...(patch.cornerRadii === undefined ? {} : { cornerRadii: structuredClone(patch.cornerRadii) }),
    ...(patch.filters === undefined ? {} : { filters: { ...current.style.filters, ...patch.filters } }),
  } } : current)(current)));
}

export function setImageFilters(document: Document, id: string, filters: Partial<ImageFilters>): Result.Result<Document, Error> {
  return setImageStyle(document, id, { filters });
}
export function setTextContent(document: Document, id: string, content: string): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "text") return Result.fail(new Error(`テキストが見つかりません: ${id}`));
  if (typeof content !== "string") return Result.fail(new Error("本文は文字列で指定してください"));
  return updateNode(document, id, (current) => current.type === "text" && current.content !== content
    ? { ...current, content, ...(current.marks ? { marks: remapTextMarks(current.content, content, current.marks) } : {}) }
    : current);
}

export function setTextMarks(document: Document, id: string, marks: TextMark[]): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "text") return Result.fail(new Error(`テキストが見つかりません: ${id}`));
  const issue = textMarkIssue(node.content, marks) ?? paletteReferenceIssue(document, marks);
  if (issue) return Result.fail(new Error(issue));
  return updateNode(document, id, (current) => current.type === "text" && sameValue(current.marks ?? [], marks)
    ? current : { ...current, marks: marks.map((mark) => ({ ...mark })) });
}

export function setTextMarkRange(document: Document, id: string, edit: TextMarkRangeEdit): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "text") return Result.fail(new Error(`テキストが見つかりません: ${id}`));
  const issue = textMarkPatchIssue(edit.content, edit.start, edit.end, edit.patch) ?? paletteReferenceIssue(document, edit.patch);
  if (issue) return Result.fail(new Error(issue));
  const marks = patchTextMarks(remapTextMarks(node.content, edit.content, node.marks ?? []), edit.start, edit.end, edit.patch);
  return updateNode(document, id, (current) => current.type === "text" && (current.content !== edit.content || !sameValue(current.marks ?? [], marks))
    ? { ...current, content: edit.content, marks } : current);
}

export function setTextStyle(document: Document, id: string, patch: Partial<TextStyle>): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "text") return Result.fail(new Error(`テキストが見つかりません: ${id}`));
  const style = {
    fontSize: patch.fontSize ?? node.style.fontSize, color: patch.color ?? node.style.color, textAlign: patch.textAlign ?? node.style.textAlign,
    fontFamily: patch.fontFamily ?? node.style.fontFamily,
    fontWeight: patch.fontWeight ?? node.style.fontWeight,
    lineHeight: patch.lineHeight ?? node.style.lineHeight,
    letterSpacing: patch.letterSpacing ?? node.style.letterSpacing,
  };
  if (!Number.isFinite(style.fontSize) || style.fontSize <= 0) return Result.fail(new Error("文字サイズは正の有限値で指定してください"));
  if (!validColor(style.color)) return Result.fail(new Error("文字色は #RRGGBB または #RRGGBBAA 形式、またはパレット参照で指定してください"));
  const colorIssue = paletteReferenceIssue(document, style.color);
  if (colorIssue) return Result.fail(new Error(colorIssue));
  if (!["left", "center", "right"].includes(style.textAlign)) return Result.fail(new Error("文字揃えが不正です"));
  if (typeof style.fontFamily !== "string" || !knownFontFamily(document.fonts, style.fontFamily)) return Result.fail(new Error(`書体が見つかりません: ${String(style.fontFamily)}（組み込みの ${TEXT_FONT_FAMILIES.join("・")} か、埋め込んだフォントのファミリ名）`));
  if (!Number.isInteger(style.fontWeight) || style.fontWeight < 100 || style.fontWeight > 900 || style.fontWeight % 100 !== 0) {
    return Result.fail(new Error("文字の太さは 100 から 900 までの 100 刻みで指定してください"));
  }
  if (!Number.isFinite(style.lineHeight) || style.lineHeight <= 0) return Result.fail(new Error("行高は正の有限値で指定してください"));
  if (!Number.isFinite(style.letterSpacing)) return Result.fail(new Error("字間は有限値で指定してください"));
  return updateNode(document, id, (current) => detachEdited(current, ((current: DocumentNode): DocumentNode => current.type === "text" && !sameValue(current.style, style) ? { ...current, style } : current)(current)));
}
