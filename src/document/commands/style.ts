import { Result } from "@praha/byethrow";

import { sameValue } from "@/document/sameValue.ts";
import { strokeDashIssue } from "@/document/strokeDash.ts";
import { valueAt } from "@/document/overrides.ts";
import { type Border, type CornerRadii, type Document, type DocumentNode, FONT_FEATURES, type FrameStyle, IMAGE_FITS, type ImageFilters, type ImageStylePatch, type PathFillRule, type RectangleStyle, SIDES, STROKE_ALIGNS, STROKE_CAPS, STROKE_JOINS, TEXT_ALIGNS, TEXT_FONT_FAMILIES, TEXT_STYLE_FIELDS, type TextMark, type TextMarkPatch, type TextMarkRangeEdit, type TextStyle, type TextStylePatch, type VectorPathCommand, VERTICAL_ALIGNS, WRITING_MODES } from "@/document/types.ts";
import { canonicalStroke, hasStrokeShape } from "@/document/stroke.ts";
import { editedVariableTargets, withChangedTextFields, withoutVariableRefs } from "@/document/variables.ts";
import { fillOf, fillPaints, validFill, validSolidOrGradient } from "@/document/fill.ts";
import { findNode, updateNode } from "@/document/commands/tree.ts";
import { FONT_WEIGHT_ISSUE, isFontWeight, knownFontFamily } from "@/document/fonts.ts";
import { isClosedPath, vectorPathIssue } from "@/document/vectorPath.ts";
import { isNonNegative, isPositive, isRatio } from "@/document/numbers.ts";
import { markFontFamilies, patchTextMarks, remapTextMarks, textMarkIssue, textMarkPatchIssue } from "@/document/textMarks.ts";
import { paletteReferenceIssue, validColor } from "@/document/colorRef.ts";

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

// 変数や文字スタイルで決まる属性を直接変えたら、その属性を従わせない（変えた値が描画で元の値に戻らないように）。
function detachEdited(before: DocumentNode, after: DocumentNode): DocumentNode {
  if (before === after) return after;
  const edited = (path: string) => !sameValue(valueAt(before, path), valueAt(after, path));
  return withChangedTextFields(withoutVariableRefs(after, editedVariableTargets(edited)), TEXT_STYLE_FIELDS.filter((field) => edited(`style.${field}`)));
}

/** 要素のスタイルを変える。直接変えた属性の、変数の参照は外す。 */
function updateStyle(document: Document, id: string, edit: (node: DocumentNode) => DocumentNode): Result.Result<Document, Error> {
  return updateNode(document, id, (current) => detachEdited(current, edit(current)));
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
  const issue = boxStyleIssue(patch) ?? paletteReferenceIssue(document, patch, node);
  if (issue) return Result.fail(new Error(issue));
  if (node.type === "path" && (patch.stroke?.align ?? "center") !== "center" && !isClosedPath(node.commands)) return Result.fail(new Error("開いたパスの線の位置は中央だけです"));
  const style = boxStylePatch(patch, node.type);
  return updateStyle(document, id, (current) => {
    if (current.type === "rectangle") return matchesPatch(current.style, style) ? current : { ...current, style: { ...current.style, ...style } };
    if (current.type === "ellipse") return matchesPatch(current.style, style) ? current : { ...current, style: { ...current.style, ...style } };
    if (current.type === "path") return matchesPatch(current.style, style) ? current : { ...current, style: { ...current.style, ...style } };
    return current;
  });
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
const STROKE_KEYS = ["color", "width", "dash", "cap", "join", "align"];

const STROKE_END_ERROR = "線の端と角の指定が不正です";

/** 色と 0 以上の太さを持ち、`keys` のほかの項目を持たない線か。 */
function isLine(line: unknown, keys: readonly string[], isColor: (value: unknown) => boolean = validColor): boolean {
  if (!line || typeof line !== "object" || Object.keys(line).some((key) => !keys.includes(key))) return false;
  const { color, width } = line as Record<string, unknown>;
  return isColor(color) && isNonNegative(width);
}

function isBorder(border: unknown): boolean {
  if (!border || typeof border !== "object" || Array.isArray(border)) return false;
  return Object.entries(border).every(([side, edge]) => (SIDES as readonly string[]).includes(side) && isLine(edge, ["color", "width"]));
}

function boxStyleIssue(patch: Partial<RectangleStyle>): string | undefined {
  if (Object.keys(patch).some((key) => !["fill", "stroke", "cornerRadii", "border"].includes(key))) return "未知のスタイル項目です";
  if (patch.fill !== undefined && !validFill(patch.fill)) return "塗りの色・グラデーション・模様が不正です";
  if (patch.stroke !== undefined && patch.stroke !== null && !isLine(patch.stroke, STROKE_KEYS, validSolidOrGradient)) return "線の色と幅が不正です";
  if (patch.stroke?.cap !== undefined && !STROKE_CAPS.includes(patch.stroke.cap)) return STROKE_END_ERROR;
  if (patch.stroke?.join !== undefined && !STROKE_JOINS.includes(patch.stroke.join)) return STROKE_END_ERROR;
  if (patch.stroke?.align !== undefined && !STROKE_ALIGNS.includes(patch.stroke.align)) return "線の位置の指定が不正です";
  if (patch.stroke && patch.stroke.dash !== undefined) {
    const issue = strokeDashIssue(patch.stroke.dash);
    if (issue) return issue;
  }
  if (patch.cornerRadii !== undefined && cornerRadiiIssue(patch.cornerRadii)) return "角丸は 0 以上の有限の数値で指定してください";
  if (patch.border !== undefined && !isBorder(patch.border)) return "辺線の色と幅が不正です";
}

function cornerRadiiIssue(radii: CornerRadii): boolean {
  return !radii || typeof radii !== "object" || Array.isArray(radii) ||
    Object.keys(radii).some((key) => !["topLeft", "topRight", "bottomRight", "bottomLeft"].includes(key)) ||
    ![radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft].every(isNonNegative);
}

function boxStylePatch(patch: Partial<RectangleStyle>, type: Parameters<typeof canonicalStroke>[1]): Partial<RectangleStyle> {
  return structuredClone({
    ...(patch.fill === undefined ? {} : { fill: fillOf(fillPaints(patch.fill)) }),
    ...(patch.stroke === undefined ? {} : { stroke: canonicalStroke(patch.stroke, type) }),
    ...(patch.cornerRadii === undefined ? {} : { cornerRadii: patch.cornerRadii }),
    ...(patch.border === undefined ? {} : { border: patch.border }),
  });
}

export function setFrameStyle(document: Document, id: string, patch: Partial<FrameStyle>): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "frame") return Result.fail(new Error(`フレームが見つかりません: ${id}`));
  const { clipContent: clipping, ...style } = patch;
  if (hasStrokeShape(style.stroke)) return Result.fail(new Error(STROKE_SHAPE_ERROR));
  const issue = boxStyleIssue(style) ?? paletteReferenceIssue(document, style, node);
  if (issue) return Result.fail(new Error(issue));
  if (patch.clipContent !== undefined && typeof patch.clipContent !== "boolean") return Result.fail(new Error("はみ出し表示の設定が不正です"));
  const clipContent = clipping ?? node.clipContent;
  const stylePatch = boxStylePatch(style, "frame");
  return updateStyle(document, id, (current) => current.type === "frame" && (clipContent !== current.clipContent || !matchesPatch(current.style, stylePatch))
    ? { ...current, style: { ...current.style, ...stylePatch }, clipContent } : current);
}

export function setBorder(document: Document, id: string, border: Border): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || (node.type !== "rectangle" && node.type !== "frame")) return Result.fail(new Error(`矩形またはフレームが見つかりません: ${id}`));
  return node.type === "frame" ? setFrameStyle(document, id, { border }) : setNodeStyle(document, id, { border });
}

function isFocalPoint(point: unknown): boolean {
  if (!point || typeof point !== "object" || Object.keys(point).some((key) => !["x", "y"].includes(key))) return false;
  const { x, y } = point as Record<string, unknown>;
  return isRatio(x) && isRatio(y);
}

const IMAGE_FILTER_CHECKS: Record<keyof ImageFilters, (value: unknown) => boolean> = {
  brightness: isNonNegative, contrast: isNonNegative, saturate: isNonNegative, grayscale: isRatio, sepia: isRatio, hueRotate: Number.isFinite,
};

function areImageFilters(filters: unknown): boolean {
  if (!filters || typeof filters !== "object" || Array.isArray(filters)) return false;
  const checks = new Map(Object.entries(IMAGE_FILTER_CHECKS));
  return Object.entries(filters).every(([key, value]) => checks.get(key)?.(value) === true);
}

export function setImageStyle(document: Document, id: string, patch: ImageStylePatch): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "image") return Result.fail(new Error(`画像が見つかりません: ${id}`));
  if (Object.keys(patch).some((key) => !["fit", "focalPoint", "cornerRadii", "filters"].includes(key))) return Result.fail(new Error("未知の画像スタイル項目です"));
  if (patch.fit !== undefined && !IMAGE_FITS.includes(patch.fit)) return Result.fail(new Error("画像のフィットが不正です"));
  if (patch.cornerRadii !== undefined && cornerRadiiIssue(patch.cornerRadii)) return Result.fail(new Error("角丸は 0 以上の有限の数値で指定してください"));
  const point = patch.focalPoint;
  if (point !== undefined && !isFocalPoint(point)) {
    return Result.fail(new Error("焦点位置は 0 から 1 の有限値で指定してください"));
  }
  if (patch.filters !== undefined && !areImageFilters(patch.filters)) {
    return Result.fail(new Error("画像フィルターの値が不正です"));
  }
  return updateStyle(document, id, (current) => current.type === "image" && !matchesPatch(current.style, patch) ? { ...current, style: {
    ...current.style, ...(patch.fit === undefined ? {} : { fit: patch.fit }),
    ...(point === undefined ? {} : { focalPoint: { x: point.x, y: point.y } }),
    ...(patch.cornerRadii === undefined ? {} : { cornerRadii: structuredClone(patch.cornerRadii) }),
    ...(patch.filters === undefined ? {} : { filters: { ...current.style.filters, ...patch.filters } }),
  } } : current);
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

function markFontIssue(document: Document, marks: readonly TextMarkPatch[]): string | null {
  const unknown = markFontFamilies(marks).find((family) => !knownFontFamily(document.fonts, family));
  return unknown === undefined ? null : `書体が見つかりません: ${unknown}`;
}

export function setTextMarks(document: Document, id: string, marks: TextMark[]): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "text") return Result.fail(new Error(`テキストが見つかりません: ${id}`));
  const issue = textMarkIssue(node.content, marks) ?? markFontIssue(document, marks) ?? paletteReferenceIssue(document, marks, node);
  if (issue) return Result.fail(new Error(issue));
  return updateNode(document, id, (current) => current.type === "text" && sameValue(current.marks ?? [], marks)
    ? current : { ...current, marks: marks.map((mark) => ({ ...mark })) });
}

export function setTextMarkRange(document: Document, id: string, edit: TextMarkRangeEdit): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "text") return Result.fail(new Error(`テキストが見つかりません: ${id}`));
  const issue = textMarkPatchIssue(edit.content, edit.start, edit.end, edit.patch) ?? markFontIssue(document, [edit.patch]) ?? paletteReferenceIssue(document, edit.patch, node);
  if (issue) return Result.fail(new Error(issue));
  const marks = patchTextMarks(remapTextMarks(node.content, edit.content, node.marks ?? []), edit.start, edit.end, edit.patch);
  return updateNode(document, id, (current) => current.type === "text" && (current.content !== edit.content || !sameValue(current.marks ?? [], marks))
    ? { ...current, content: edit.content, marks } : current);
}

export function setTextStyle(document: Document, id: string, patch: TextStylePatch): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "text") return Result.fail(new Error(`テキストが見つかりません: ${id}`));
  const maxLines = patch.maxLines === null ? undefined : patch.maxLines ?? node.style.maxLines;
  const requested = patch.fontFeatures === null ? [] : patch.fontFeatures ?? node.style.fontFeatures ?? [];
  if (!requested.every((feature) => FONT_FEATURES.includes(feature))) return Result.fail(new Error(`字形の機能は ${FONT_FEATURES.join("・")} で指定してください`));
  const fontFeatures = FONT_FEATURES.filter((feature) => requested.includes(feature));
  const style: TextStyle = {
    fontSize: patch.fontSize ?? node.style.fontSize, color: patch.color ?? node.style.color, textAlign: patch.textAlign ?? node.style.textAlign,
    stroke: patch.stroke === undefined ? node.style.stroke : patch.stroke,
    fontFamily: patch.fontFamily ?? node.style.fontFamily,
    fontWeight: patch.fontWeight ?? node.style.fontWeight,
    lineHeight: patch.lineHeight ?? node.style.lineHeight,
    letterSpacing: patch.letterSpacing ?? node.style.letterSpacing,
    writingMode: patch.writingMode ?? node.style.writingMode,
    verticalAlign: patch.verticalAlign ?? node.style.verticalAlign,
    ...(maxLines === undefined ? {} : { maxLines }),
    ...(fontFeatures.length === 0 ? {} : { fontFeatures }),
  };
  if (maxLines !== undefined && !(Number.isInteger(maxLines) && maxLines > 0)) return Result.fail(new Error("最大行数は 1 以上の整数で指定してください"));
  if (!isPositive(style.fontSize)) return Result.fail(new Error("文字サイズは正の有限値で指定してください"));
  if (!validSolidOrGradient(style.color)) return Result.fail(new Error("文字色は #RRGGBB または #RRGGBBAA 形式、パレット参照、線形か放射状のグラデーションで指定してください"));
  if (style.stroke !== null && !isLine(style.stroke, ["color", "width"])) return Result.fail(new Error("文字の線の色と幅が不正です"));
  const colorIssue = paletteReferenceIssue(document, { color: style.color, stroke: style.stroke }, node);
  if (colorIssue) return Result.fail(new Error(colorIssue));
  if (!TEXT_ALIGNS.includes(style.textAlign)) return Result.fail(new Error("文字揃えが不正です"));
  if (!VERTICAL_ALIGNS.includes(style.verticalAlign)) return Result.fail(new Error(`行の位置は ${VERTICAL_ALIGNS.join("・")} で指定してください`));
  if (!WRITING_MODES.includes(style.writingMode)) return Result.fail(new Error(`組み方向は ${WRITING_MODES.join("・")} で指定してください`));
  if (typeof style.fontFamily !== "string" || !knownFontFamily(document.fonts, style.fontFamily)) return Result.fail(new Error(`書体が見つかりません: ${String(style.fontFamily)}（組み込みの ${TEXT_FONT_FAMILIES.join("・")} か、埋め込んだフォントのファミリ名）`));
  if (!isFontWeight(style.fontWeight)) return Result.fail(new Error(FONT_WEIGHT_ISSUE));
  if (!isPositive(style.lineHeight)) return Result.fail(new Error("行高は正の有限値で指定してください"));
  if (!Number.isFinite(style.letterSpacing)) return Result.fail(new Error("字間は有限値で指定してください"));
  return updateStyle(document, id, (current) => current.type === "text" && !sameValue(current.style, style) ? { ...current, style } : current);
}
