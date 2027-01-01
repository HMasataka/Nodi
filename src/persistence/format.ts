import { Result } from "@praha/byethrow";
import { z } from "zod";

import { canonicalStroke } from "@/document/stroke.ts";
import { errorMessage } from "@/document/errors.ts";
import { hasIcon } from "@/document/iconLibrary.ts";
import { strokeDashIssue } from "@/document/strokeDash.ts";
import { textMarkIssue } from "@/document/textMarks.ts";
import type { ValidationIssue } from "@/document/issues.ts";
import { ANIMATABLE_PROPERTIES, type Animation, ANIMATION_TRIGGERS, BLEND_MODES, bySide, type ComponentDefinition, DEFAULT_ANIMATION_DELAY, DEFAULT_ANIMATION_REPEAT, DEFAULT_EASING, DEFAULT_ICON_STYLE, DEFAULT_IMAGE_FILTERS, DEFAULT_IMAGE_STYLE, DEFAULT_LAYOUT_ALIGNMENT, DEFAULT_LAYOUT_GAP, DEFAULT_LAYOUT_JUSTIFY, DEFAULT_LAYOUT_MODE, DEFAULT_LAYOUT_PADDING, DEFAULT_PATH_FILL_RULE, DEFAULT_SHADOW_KIND, DEFAULT_SHADOW_SPREAD, DEFAULT_SIZE_CONSTRAINT, DEFAULT_TEXT_STYLE, type Document, type DocumentNode, EASINGS, type EmbeddedFont, FONT_FEATURES, FONT_SOURCE_PATTERN, FONT_STYLES, type GridColumn, HEX_COLOR_PATTERN, ICON_LIBRARIES, IMAGE_FITS, IMAGE_SOURCE_PATTERN, type InstanceOverride, LAYOUT_ALIGNMENTS, LAYOUT_JUSTIFIES, LAYOUT_MODES, MAX_FONT_SOURCE_LENGTH, MAX_GRAIN_SIZE, MAX_GRID_COLUMNS, MAX_IMAGE_SOURCE_LENGTH, MIN_GRAIN_SIZE, MIN_PATTERN_SPACING, type Padding, type Page, type PaletteColor, PATH_FILL_RULES, PATTERN_KINDS, PINNED_EDGES, type Repeat, REPEAT_ATTRIBUTES, type Shadow, SHADOW_KINDS, type SharedTextStyle, SIDES, SIZE_MODES, type SizeConstraint, type SpacingToken, STROKE_ALIGNS, STROKE_CAPS, STROKE_JOINS, TEXT_ALIGNS, TEXT_STYLE_FIELDS, type TextStyleUse, type Variable, VARIABLE_TARGETS, type VariableRefs, type VariableTarget, VERTICAL_ALIGNS, WRITING_MODES, ZERO_CORNER_RADII } from "@/document/types.ts";
import { applyOverride, excludedOverrideKeys, mapDocumentOverrides, type OverrideIssue } from "@/document/overrides.ts";
import { childGroups, type TreeNode } from "@/document/childGroups.ts";
import { compactPadding, uniformPadding } from "@/document/padding.ts";
import { definitionInteractionPlaces, destinationFrameIds, interactionIssue, placedInteraction } from "@/document/interactions.ts";
import { FONT_WEIGHT_ISSUE, fontFamilyNameIssue, isBuiltinFontFamily, isFontWeight } from "@/document/fonts.ts";
import { isSkewAngle, isSkewed, normalizeRotation, skewAttributes } from "@/document/transform.ts";
import { MAX_PATH_COMMANDS, MIN_PATH_COMMANDS, vectorPathIssue } from "@/document/vectorPath.ts";
import { OVERRIDE_PATH_SEPARATOR, overrideTarget, pointsToDefinitionRoot } from "@/document/overridePath.ts";
import { repeatCells, repeatIssue, rowVariant } from "@/document/repeat.ts";
import { VARIABLE_TARGET_RULES, variableTargetsOf } from "@/document/variables.ts";
import { variantSelectionIssue, variantValuesText } from "@/document/instances.ts";

const id = z.string().refine((value) => value.trim().length > 0, "ID は空にできません");
// 要素の ID は、入れ子のインスタンスを指すオーバーライドのパスの区切りと紛れないよう `/` を含められない。
const nodeId = id.refine((value) => !value.includes(OVERRIDE_PATH_SEPARATOR), `要素の ID に ${OVERRIDE_PATH_SEPARATOR} は使えません`);
const name = z.string().refine((value) => value.trim().length > 0, "名前は空にできません");
const coordinate = z.number().finite();
const dimension = z.number().finite().positive();
const opacity = z.number().finite().min(0).max(1);
const geometry = { x: coordinate, y: coordinate, width: dimension, height: dimension, rotation: coordinate.optional(), opacity: opacity.optional() };

const hexColor = z.string().regex(HEX_COLOR_PATTERN);
const paletteRef = z.strictObject({ type: z.literal("palette"), id });
const color = z.union([hexColor, paletteRef]);
const themeName = z.string().trim().min(1);
// 削除済みの色と変数の印。使われている間だけ残す。
const deleted = z.literal(true).optional();
const paletteColor = z.strictObject({ id, name, color: hexColor, themes: z.record(themeName, hexColor).optional(), deleted });
const spacingToken = z.strictObject({ id, name, value: z.number().finite().nonnegative() });
// 影。保存時は外側（kind: "outer"）と広がり 0 を省く。
const wireShadow = z.strictObject({ kind: z.literal("inner").optional(), color, offsetX: coordinate, offsetY: coordinate, blur: z.number().finite().nonnegative(), spread: coordinate.optional() });
const normalizedShadow = z.strictObject({ kind: z.enum(SHADOW_KINDS), color, offsetX: coordinate, offsetY: coordinate, blur: z.number().finite().nonnegative(), spread: coordinate });
const blur = z.number().finite().nonnegative();
const sizeMode = z.enum(SIZE_MODES);
const sizeConstraint = z.strictObject({ mode: sizeMode, min: dimension.optional(), max: dimension.optional() })
  .refine((value) => value.min === undefined || value.max === undefined || value.min <= value.max, "最小値は最大値以下にしてください");
// 繰り返し。値が入れ先の属性に合うかは、上書きと同じ検証で確かめる。
const repeat = z.strictObject({ componentRef: id, fields: z.array(z.strictObject({ name, target: id.optional(), attribute: z.enum(REPEAT_ATTRIBUTES) })),
  rows: z.array(z.record(z.string(), z.union([z.string(), z.boolean(), z.lazy(() => fill), z.record(z.string(), z.string())]))) });
const layoutMode = z.enum(LAYOUT_MODES);
const layoutAlignment = z.enum(LAYOUT_ALIGNMENTS);
const layoutJustify = z.enum(LAYOUT_JUSTIFIES);
const paddingValue = z.number().finite().nonnegative();
// 内部では常に4辺を持つ。保存形式では、4辺が同じなら1つの数値（全辺共通）に畳む。
const layoutPadding = z.strictObject(bySide(paddingValue));
const wireLayoutPadding = z.union([paddingValue, layoutPadding]);
const layoutGap = z.number().finite().nonnegative();
const gridColumn = z.discriminatedUnion("mode", [z.strictObject({ mode: z.literal("fixed"), size: dimension }),
  z.strictObject({ mode: z.literal("fill"), size: dimension.optional() }), z.strictObject({ mode: z.literal("hug") })]);
const gridColumns = z.array(gridColumn).min(1).max(MAX_GRID_COLUMNS);
const animatableProperty = z.enum(ANIMATABLE_PROPERTIES);
const animationTrigger = z.enum(ANIMATION_TRIGGERS);
const easing = z.enum(EASINGS);
const animationTime = z.number().finite().nonnegative();
const keyframe = z.strictObject({ time: animationTime, value: coordinate, easing: easing.optional() });
const animationTrack = z.strictObject({ property: animatableProperty, keyframes: z.array(keyframe).min(1) })
  .refine((track) => track.keyframes.every((item, index) => index === 0 || track.keyframes[index - 1].time <= item.time), "キーフレームを時刻順に指定してください");
const animation = z.strictObject({ id, name, trigger: animationTrigger, duration: dimension, delay: animationTime.optional(), repeat: z.number().int().positive().optional(), tracks: z.array(animationTrack).min(1) })
  .refine((value) => new Set(value.tracks.map((track) => track.property)).size === value.tracks.length, "同じ属性のトラックを複数指定できません");
const normalizedKeyframe = z.strictObject({ time: animationTime, value: coordinate, easing });
const normalizedAnimationTrack = z.strictObject({ property: animatableProperty, keyframes: z.array(normalizedKeyframe).min(1) })
  .refine((track) => track.keyframes.every((item, index) => index === 0 || track.keyframes[index - 1].time < item.time), "キーフレームを時刻順に、時刻を重ねずに指定してください");
const normalizedAnimation = z.strictObject({ id, name, trigger: animationTrigger, duration: dimension, delay: animationTime, repeat: z.number().int().positive(), tracks: z.array(normalizedAnimationTrack).min(1) })
  .refine((value) => new Set(value.tracks.map((track) => track.property)).size === value.tracks.length, "同じ属性のトラックを複数指定できません");
// 属性ごとに参照する変数の ID。参照先があり、種類と属性が合うかは checkVariables で確かめる。
const variableRefs = z.strictObject(Object.fromEntries(VARIABLE_TARGETS.map((target) => [target, id.optional()])) as Record<VariableTarget, z.ZodOptional<typeof id>>);
// 反転は裏返した向きだけを true で持つ。false は書かない（既定値の表し方を1つにする）。
const flip = z.literal(true).optional();
const skew = z.number().refine((value) => isSkewAngle(value) && value !== 0, "傾斜は -90 より大きく 90 より小さい、0 以外の角度で指定してください").optional();
// 注記は空でない文字列。注記がなければ属性ごと省く（空文字で「なし」を表さない）。
const annotation = z.string().min(1, "注記に空文字は指定できません");
// 組み合わせがあるか、行き先のフレームがあるかは checkInteractions で確かめる。
const variantAction = z.strictObject({ type: z.literal("variant"), values: z.record(z.string(), z.string()) });
const noAction = z.strictObject({ type: z.literal("none") });
const interactions = z.strictObject({
  hover: z.discriminatedUnion("type", [variantAction, noAction]).optional(),
  click: z.discriminatedUnion("type", [z.strictObject({ type: z.literal("navigate"), frameId: id }), z.strictObject({ type: z.literal("back") }), variantAction, noAction]).optional(),
}).refine((value) => value.hover !== undefined || value.click !== undefined, "きっかけを1つ以上指定してください");
const backdropBlur = z.number().finite().positive();
const grain = z.strictObject({ size: z.number().min(MIN_GRAIN_SIZE).max(MAX_GRAIN_SIZE), amount: z.number().positive().max(1) });
const wireGeometry = { ...geometry, page: id.optional(), skewX: skew, skewY: skew, flipX: flip, flipY: flip, annotation: annotation.optional(), interactions: interactions.optional(), variableRefs: variableRefs.optional(), visible: z.boolean().optional(), layoutPositioning: z.literal("absolute").optional(), pinnedEdge: z.enum(PINNED_EDGES).optional(), blendMode: z.enum(BLEND_MODES).optional(), grain: grain.optional(), shadows: z.array(wireShadow).optional(), blur: blur.optional(), widthConstraint: sizeConstraint.optional(), heightConstraint: sizeConstraint.optional(), animations: z.array(animation).optional() };
const unit = z.number().finite().min(0).max(1);
const point = z.strictObject({ x: unit, y: unit });
const stop = z.strictObject({ position: unit, color });
const stops = z.array(stop).min(2).refine((items) => items.every((item, index) => index === 0 || items[index - 1].position <= item.position), "色ストップを位置順に指定してください");
const linearFill = z.strictObject({ type: z.literal("linear"), start: point, end: point, stops })
  .refine((value) => value.start.x !== value.end.x || value.start.y !== value.end.y, "方向の始点と終点は異なる位置にしてください");
const conicFill = z.strictObject({ type: z.literal("conic"), center: point, angle: coordinate, stops });
const radialFill = z.strictObject({ type: z.literal("radial"), center: point, radius: unit.positive(), stops });
const patternFill = z.strictObject({ type: z.literal("pattern"), pattern: z.enum(PATTERN_KINDS), spacing: z.number().finite().min(MIN_PATTERN_SPACING), size: dimension, angle: coordinate, color, background: color.nullable() });
const paint = z.union([color, linearFill, radialFill, conicFill, patternFill]);
const fill = z.union([paint, z.array(paint).min(2, "塗りの配列には2つ以上を指定してください。1つなら配列にしません")]).nullable();
const fontWeight = z.number().refine(isFontWeight, FONT_WEIGHT_ISSUE);
const nonnegative = z.number().finite().nonnegative();
const cornerRadii = z.strictObject({ topLeft: nonnegative, topRight: nonnegative, bottomRight: nonnegative, bottomLeft: nonnegative });
const strokeDash = z.array(z.number()).superRefine((value, context) => {
  const issue = strokeDashIssue(value);
  if (issue) context.addIssue({ code: "custom", message: issue });
});
const solidOrGradient = z.union([color, linearFill, radialFill]);
const stroke = z.strictObject({ color: solidOrGradient, width: nonnegative, dash: strokeDash.optional(), align: z.enum(STROKE_ALIGNS).optional() }).nullable();
const shapeStyle = z.strictObject({ fill, stroke: stroke.optional() });
const normalizedShapeStyle = z.strictObject({ fill, stroke });
// パスの線だけが端と角の形を持てる。矩形・楕円・フレームの線は閉じた内側線なので持たない（strictObject で拒否する）。
const pathStroke = z.strictObject({ color: solidOrGradient, width: nonnegative, dash: strokeDash.optional(), cap: z.enum(STROKE_CAPS).optional(), join: z.enum(STROKE_JOINS).optional(), align: z.enum(STROKE_ALIGNS).optional() }).nullable();
const pathStyle = z.strictObject({ fill, stroke: pathStroke.optional() });
const normalizedPathStyle = z.strictObject({ fill, stroke: pathStroke });
const vectorCommand = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("move"), x: coordinate, y: coordinate }),
  z.strictObject({ kind: z.literal("line"), x: coordinate, y: coordinate }),
  z.strictObject({ kind: z.literal("cubic"), x1: coordinate, y1: coordinate, x2: coordinate, y2: coordinate, x: coordinate, y: coordinate }),
  z.strictObject({ kind: z.literal("close") }),
]);
const vectorCommands = z.array(vectorCommand).min(MIN_PATH_COMMANDS).max(MAX_PATH_COMMANDS)
  .refine((value) => vectorPathIssue(value, "nonzero") === null, "パス命令の順序が不正です");
const fillRule = z.enum(PATH_FILL_RULES);
const borderEdge = z.strictObject({ color, width: nonnegative });
const border = z.strictObject(bySide(borderEdge.optional()));
const boxStyle = z.strictObject({ ...shapeStyle.shape, cornerRadii: cornerRadii.optional(), border: border.optional() });
const normalizedBoxStyle = z.strictObject({ ...normalizedShapeStyle.shape, cornerRadii, border });
// 組み込みの書体か、文書に埋め込んだフォントのファミリ名。どちらかは checkFonts で確かめる。
const fontFamily = z.string().min(1);
const fontWeightRange = z.number().finite().min(1).max(1000);
const embeddedFont = z.strictObject({ id, family: z.string(), style: z.enum(FONT_STYLES), weight: z.tuple([fontWeightRange, fontWeightRange]),
  source: z.string().max(MAX_FONT_SOURCE_LENGTH).regex(FONT_SOURCE_PATTERN) });
const wireEmbeddedFont = z.strictObject({ id, family: z.string(), style: z.enum(FONT_STYLES).optional(), weight: z.union([fontWeightRange, z.tuple([fontWeightRange, fontWeightRange])]),
  source: z.string().max(MAX_FONT_SOURCE_LENGTH).regex(FONT_SOURCE_PATTERN) });
// 数値の変数は 0 以上の有限値（文字サイズから参照する変数は checkVariables で正の値に限る）。フォントの変数は書体と太さの組。
const variableValue = z.number().finite().nonnegative();
const variable = z.discriminatedUnion("type", [
  z.strictObject({ id, name, type: z.literal("number"), value: variableValue, themes: z.record(themeName, variableValue).optional(), deleted }),
  z.strictObject({ id, name, type: z.literal("font"), family: fontFamily, weight: fontWeight, deleted }),
]);
const lineHeight = z.number().finite().positive();
const textStyleBase = { fontSize: z.number().finite().positive(), color: solidOrGradient, textAlign: z.enum(TEXT_ALIGNS), maxLines: z.number().int().positive().optional(),
  fontFeatures: z.array(z.enum(FONT_FEATURES)).min(1).refine((value) => FONT_FEATURES.filter((feature) => value.includes(feature)).join() === value.join(), `字形の機能は ${FONT_FEATURES.join("・")} の順に、重ねずに指定してください`).optional() };
const textMark = z.strictObject({ start: z.number().int().nonnegative(), end: z.number().int().positive(), color: color.optional(),
  fontWeight: fontWeight.optional(), fontSize: z.number().finite().positive().optional(), fontFamily: fontFamily.optional(),
  underline: z.literal(true).optional(), strikethrough: z.literal(true).optional(), ruby: z.string().min(1).optional(), code: z.literal(true).optional() });
const textStyle = z.strictObject({ ...textStyleBase, fontFamily: fontFamily.optional(), fontWeight: fontWeight.optional(), lineHeight: lineHeight.optional(), letterSpacing: coordinate.optional(), writingMode: z.enum(WRITING_MODES).optional(), verticalAlign: z.enum(VERTICAL_ALIGNS).optional(), stroke: borderEdge.nullable().optional() });
// 文字スタイルと、テキストからの参照。参照先があるかは checkTextStyles で確かめる。
const page = z.strictObject({ id, name });
const sharedTextStyle = z.strictObject({ id, name, fontFamily, fontWeight, fontSize: z.number().finite().positive(), lineHeight, letterSpacing: coordinate,
  variableRefs: z.strictObject({ fontSize: id.optional(), font: id.optional() }).optional() });
const textStyleUse = z.strictObject({ id, changed: z.array(z.enum(TEXT_STYLE_FIELDS)).min(1).refine((fields) => new Set(fields).size === fields.length, "同じ項目を複数指定できません").optional() });
const normalizedTextStyle = z.strictObject({ ...textStyleBase, fontFamily, fontWeight, lineHeight, letterSpacing: coordinate, writingMode: z.enum(WRITING_MODES), verticalAlign: z.enum(VERTICAL_ALIGNS), stroke: borderEdge.nullable() });
const intensity = z.number().finite().min(0).max(1);
const filterFields = { brightness: nonnegative, contrast: nonnegative, saturate: nonnegative, grayscale: intensity, sepia: intensity, hueRotate: coordinate };
const imageFilters = z.strictObject({ brightness: nonnegative.optional(), contrast: nonnegative.optional(), saturate: nonnegative.optional(), grayscale: intensity.optional(), sepia: intensity.optional(), hueRotate: coordinate.optional() });
const normalizedImageFilters = z.strictObject(filterFields);
const fit = z.enum(IMAGE_FITS);
const focalPoint = z.strictObject({ x: intensity, y: intensity });
const imageStyle = z.strictObject({ fit: fit.optional(), focalPoint: focalPoint.optional(), cornerRadii: cornerRadii.optional(), filters: imageFilters.optional() });
const normalizedImageStyle = z.strictObject({ fit, focalPoint, cornerRadii, filters: normalizedImageFilters });
const iconLibrary = z.enum(ICON_LIBRARIES);
// 名前がアイコン集にあるかは checkIcons で確かめる（アイコン集ごとに名前が違うため）。
const iconName = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "アイコンの名前は小文字の英数字とハイフンで指定してください");
const iconStrokeWidth = z.number().finite().positive();
const iconStyle = z.strictObject({ color: color.optional(), strokeWidth: iconStrokeWidth.optional() });
const normalizedIconStyle = z.strictObject({ color, strokeWidth: iconStrokeWidth });

// 上書きは要素と同じ形の部分的な差分。形の検証は、定義の要素へ重ねた結果を要素の検証に通して行う（overrideValueIssues）。
const instanceOverride = z.record(z.string(), z.unknown());
const wireInstanceOverride = instanceOverride;
// 組み合わせの差分のキーと属性は、インスタンスの上書きと同じ規則で checkOverrideKeys が確かめる。
const componentProperty = z.strictObject({ name, values: z.array(name).min(1) });
const variantValues = z.record(z.string(), z.string());
const wireComponentVariant = z.strictObject({ values: variantValues, overrides: z.record(z.string(), wireInstanceOverride).optional() });
const componentVariant = z.strictObject({ values: variantValues, overrides: z.record(z.string(), instanceOverride) });


// 共通項目の省略可否はスキーマを型の情報源にする。
type WireCommonFields = { id: string; name: string } & z.infer<z.ZodObject<typeof wireGeometry>>;
type WireFrameLayout = {
  layoutMode?: z.infer<typeof layoutMode>;
  padding?: z.infer<typeof wireLayoutPadding>;
  gap?: number;
  paddingRef?: string;
  gapRef?: string;
  layoutWrap?: true;
  rowGap?: number;
  gridColumns?: GridColumn[];
  gridRowHeight?: number;
  theme?: string;
  alignItems?: z.infer<typeof layoutAlignment>;
  justifyContent?: z.infer<typeof layoutJustify>;
};
/** @internal */
export type WireNode = WireCommonFields & (
  | { type: "rectangle"; backdropBlur?: number; style: z.infer<typeof boxStyle>; isMask?: true }
  | { type: "ellipse"; backdropBlur?: number; style: z.infer<typeof shapeStyle>; isMask?: true }
  | { type: "path"; backdropBlur?: number; isMask?: true; style: z.infer<typeof pathStyle>; commands: z.infer<typeof vectorCommands>; fillRule?: z.infer<typeof fillRule> }
  | { type: "image"; style: z.infer<typeof imageStyle>; source: string }
  | { type: "icon"; library: z.infer<typeof iconLibrary>; icon: string; style?: z.infer<typeof iconStyle> }
  | { type: "text"; isMask?: true; style: z.infer<typeof textStyle>; textStyle?: TextStyleUse; content: string; marks?: z.infer<typeof textMark>[] }
  | { type: "instance"; componentRef: string; overrides?: Record<string, Record<string, unknown>>; slots?: Record<string, WireNode[]>; variant?: Record<string, string> }
  | { type: "note"; content: string; exportable?: true }
  | ({ type: "frame"; backdropBlur?: number; style: z.infer<typeof boxStyle>; clipContent?: boolean; slot?: true; repeat?: Repeat; children: WireNode[] } & WireFrameLayout)
);
interface WireComponentDefinition { id: string; name: string; node: WireNode; properties?: z.infer<typeof componentProperty>[]; variants?: z.infer<typeof wireComponentVariant>[] }

const nodeSchema: z.ZodType<WireNode> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.strictObject({ id: nodeId, name, type: z.literal("rectangle"), ...wireGeometry, backdropBlur: backdropBlur.optional(), isMask: z.literal(true).optional(), style: boxStyle }),
    z.strictObject({ id: nodeId, name, type: z.literal("ellipse"), ...wireGeometry, backdropBlur: backdropBlur.optional(), isMask: z.literal(true).optional(), style: shapeStyle }),
    z.strictObject({ id: nodeId, name, type: z.literal("path"), ...wireGeometry, backdropBlur: backdropBlur.optional(), isMask: z.literal(true).optional(), commands: vectorCommands, fillRule: fillRule.optional(), style: pathStyle }),
    z.strictObject({ id: nodeId, name, type: z.literal("image"), ...wireGeometry, style: imageStyle, source: z.string().max(MAX_IMAGE_SOURCE_LENGTH).regex(IMAGE_SOURCE_PATTERN) }),
    z.strictObject({ id: nodeId, name, type: z.literal("icon"), ...wireGeometry, library: iconLibrary, icon: iconName, style: iconStyle.optional() }),
    z.strictObject({ id: nodeId, name, type: z.literal("frame"), ...wireGeometry, backdropBlur: backdropBlur.optional(), style: boxStyle, clipContent: z.boolean().optional(),
      layoutMode: layoutMode.optional(), padding: wireLayoutPadding.optional(), gap: layoutGap.optional(), paddingRef: id.optional(), gapRef: id.optional(), layoutWrap: z.literal(true).optional(), rowGap: layoutGap.optional(), gridColumns: gridColumns.optional(), gridRowHeight: dimension.optional(), theme: themeName.optional(), slot: z.literal(true).optional(), repeat: repeat.optional(), alignItems: layoutAlignment.optional(), justifyContent: layoutJustify.optional(),
      children: z.array(nodeSchema) }),
    z.strictObject({ id: nodeId, name, type: z.literal("text"), ...wireGeometry, isMask: z.literal(true).optional(), content: z.string(), style: textStyle, textStyle: textStyleUse.optional(), marks: z.array(textMark).optional() }),
    z.strictObject({ id: nodeId, name, type: z.literal("instance"), ...wireGeometry, componentRef: id, overrides: z.record(z.string(), wireInstanceOverride).optional(), slots: z.record(z.string(), z.array(nodeSchema)).optional(), variant: variantValues.optional() }),
    z.strictObject({ id: nodeId, name, type: z.literal("note"), ...wireGeometry, content: z.string(), exportable: z.literal(true).optional() }),
  ]),
);

const componentDefinition = z.strictObject({ id, name, node: nodeSchema, properties: z.array(componentProperty).min(1).optional(), variants: z.array(wireComponentVariant).min(1).optional() });

type AnyNode = WireNode | DocumentNode;
type IssuePath = (string | number)[];
type Issues = { addIssue(issue: { code: "custom"; path: IssuePath; message: string }): void };
type ComponentLike = { id: string; node: AnyNode; properties?: { name: string; values: string[] }[]; variants?: { values: Record<string, string>; overrides?: Record<string, InstanceOverride> }[] };
/** 検証する文書。保存形式と内部モデルのどちらも渡せるよう、検証で見る項目だけを持つ。 */
interface CheckedDocument {
  children: AnyNode[];
  components?: ComponentLike[];
  palette?: PaletteColor[];
  spacing?: SpacingToken[];
  themes?: string[];
  fonts?: { id: string; family: string; style?: string; weight: number | [number, number] }[];
  variables?: Variable[];
  textStyles?: SharedTextStyle[];
  pages?: Page[];
}

/** たどっている要素。`inDefinition` はコンポーネントの定義の中か（slot に差し替えた中身は定義の外のもの）。 */
interface NodeEntry<N> { node: N; path: IssuePath; inDefinition: boolean }

/** 要素の木をたどるときに呼ぶ関数。問題を報告する順番は、どこで呼ばれるかで決まる。 */
interface NodeVisitor<N> {
  /** 子より先。 */
  enter?(entry: NodeEntry<N>): void;
  /** インスタンスの slot の、差し替えた中身の前。 */
  slot?(entry: NodeEntry<N>, key: string, path: IssuePath): void;
  /** 子より後。 */
  leave?(entry: NodeEntry<N>): void;
}
interface DocumentVisitor<N, C> extends NodeVisitor<N> {
  enterComponent?(component: C, path: IssuePath): void;
  leaveComponent?(component: C, path: IssuePath): void;
}

function walkNode<N extends AnyNode & TreeNode<N>>(entry: NodeEntry<N>, visitor: NodeVisitor<N>) {
  const { node, path, inDefinition } = entry;
  visitor.enter?.(entry);
  for (const group of childGroups(node)) {
    const groupPath = [...path, ...group.path];
    if (node.type === "instance") visitor.slot?.(entry, String(group.path[1]), groupPath);
    group.nodes.forEach((child, index) => walkNode({ node: child, path: [...groupPath, index], inDefinition: inDefinition && node.type !== "instance" }, visitor));
  }
  visitor.leave?.(entry);
}

function walkChildren<N extends AnyNode & TreeNode<N>>(document: { children: N[] }, visitor: NodeVisitor<N>) {
  document.children.forEach((node, index) => walkNode({ node, path: ["children", index], inDefinition: false }, visitor));
}

function walkComponents<N extends AnyNode & TreeNode<N>, C extends { node: N }>(document: { components?: C[] }, visitor: DocumentVisitor<N, C>) {
  (document.components ?? []).forEach((component, index) => {
    const path = ["components", index];
    visitor.enterComponent?.(component, path);
    walkNode({ node: component.node, path: [...path, "node"], inDefinition: true }, visitor);
    visitor.leaveComponent?.(component, path);
  });
}

/** 文書の要素と、コンポーネントの定義の中の要素を、slot の中身も含めてたどる。 */
function walkDocument<N extends AnyNode & TreeNode<N>, C extends { node: N }>(document: { children: N[]; components?: C[] }, visitor: DocumentVisitor<N, C>) {
  walkChildren(document, visitor);
  walkComponents(document, visitor);
}

/** 上書きの1つ。`target` は指した要素、`root` は定義のルートを指しているか（組み合わせの差分はルートも指せるので、常に false）。 */
interface OverrideEntry<N> { key: string; override: InstanceOverride; path: IssuePath; target: N | undefined; root: boolean }

/** インスタンスの上書きと、繰り返しの行の値と、コンポーネントの組み合わせの差分をたどる。定義のないインスタンスの上書きは飛ばす。 */
function walkOverrides<N extends AnyNode & TreeNode<N>, C extends { id: string; node: N; variants?: { overrides?: Record<string, InstanceOverride> }[] }>(
  document: { children: N[]; components?: C[] }, visit: (entry: OverrideEntry<N>) => void) {
  const components = new Map((document.components ?? []).map((component) => [component.id, component.node]));
  const definitionOf = (ref: string) => components.get(ref);
  const visitAll = (definition: N, overrides: Record<string, InstanceOverride> | undefined, path: IssuePath, allowRoot: boolean) => {
    for (const [key, override] of Object.entries(overrides ?? {})) {
      visit({ key, override, path: [...path, key], target: overrideTarget(definition, key, definitionOf),
        root: !allowRoot && pointsToDefinitionRoot(definition, key, definitionOf) });
    }
  };
  walkDocument<N, C>(document, {
    leave({ node, path }) {
      if (node.type === "frame" && node.repeat) {
        for (const { row, name, ...cell } of repeatCells<N>(node.repeat, definitionOf)) visit({ ...cell, path: [...path, "repeat", "rows", row, name], root: false });
      }
      if (node.type !== "instance") return;
      const definition = definitionOf(node.componentRef);
      if (definition) visitAll(definition, node.overrides, [...path, "overrides"], false);
    },
    leaveComponent(component, path) {
      component.variants?.forEach((variant, index) => visitAll(component.node, variant.overrides, [...path, "variants", index, "overrides"], true));
    },
  });
}

/** 渡した ID が前に渡したものと重なっていれば報告する関数を作る。 */
function duplicateIdCheck(context: Issues): (id: string, path: IssuePath) => void {
  const seen = new Set<string>();
  return (id, path) => {
    if (seen.has(id)) context.addIssue({ code: "custom", path: [...path, "id"], message: `ID が重複しています: ${id}` });
    seen.add(id);
  };
}

function checkTextMarks({ node, path }: NodeEntry<AnyNode>, context: Issues) {
  if (node.type !== "text" || !node.marks) return;
  const issue = textMarkIssue(node.content, node.marks);
  if (issue) context.addIssue({ code: "custom", path: [...path, "marks"], message: issue });
}

// 文書の要素の ID は、文書の中で重ならない。コンポーネントの定義の中の ID とは重なってもよい。
function checkChildren(document: CheckedDocument, context: Issues) {
  const checkId = duplicateIdCheck(context);
  walkChildren(document, { enter(entry) { checkId(entry.node.id, entry.path); checkTextMarks(entry, context); } });
}

// コンポーネントの ID と定義の中の要素の ID は、すべてのコンポーネントを通して重ならない。
function checkDefinitions(document: CheckedDocument, context: Issues) {
  const checkId = duplicateIdCheck(context);
  walkComponents<AnyNode, ComponentLike>(document, {
    enterComponent(component, path) { checkId(component.id, path); },
    enter(entry) { checkId(entry.node.id, entry.path); checkTextMarks(entry, context); },
  });
}

// slot はコンポーネントの定義の中のフレームだけに付けられる。インスタンスの slot のキーは、定義の slot のフレームを指さなければならない。
function checkSlots(document: CheckedDocument, context: Issues) {
  const components = new Map((document.components ?? []).map((component) => [component.id, component.node]));
  const definitionOf = (ref: string) => components.get(ref);
  walkDocument(document, {
    enter({ node, path, inDefinition }) {
      if (node.type === "frame" && node.slot && !inDefinition) context.addIssue({ code: "custom", path: [...path, "slot"], message: "slot はコンポーネントの定義の中のフレームにだけ付けられます" });
    },
    slot({ node }, key, path) {
      const definition = node.type === "instance" ? definitionOf(node.componentRef) : undefined;
      if (!definition) return;
      const target = overrideTarget(definition, key, definitionOf);
      if (!(target?.type === "frame" && target.slot)) context.addIssue({ code: "custom", path, message: `slot が見つかりません: ${key}` });
    },
  });
}

// オーバーライド（インスタンスの上書きと組み合わせの差分）のキーは、定義のツリー（入れ子のインスタンスはその定義）の中の要素を指さなければならない。
// インスタンスの上書きは定義のルートを指せない（ルートはインスタンス自身の属性で決める）。組み合わせの差分はルートも指せる。
function checkOverrideKeys(document: CheckedDocument, context: Issues) {
  walkOverrides<AnyNode, ComponentLike>(document, ({ key, override, path, target, root }) => {
    if (!target) { context.addIssue({ code: "custom", path, message: `オーバーライド対象が見つかりません: ${key}` }); return; }
    if (root) { context.addIssue({ code: "custom", path, message: `定義のルートは上書きできません（インスタンス自身の属性で指定します）: ${key}` }); return; }
    const excluded = excludedOverrideKeys(target.type, override);
    if (excluded.length > 0) context.addIssue({ code: "custom", path, message: `${target.type} には上書きできない属性です: ${excluded.join(", ")}` });
  });
}

// 属性と組み合わせは一緒に持ち、組み合わせは全属性の宣言済みの値を重複なく指定する。インスタンスは定義にある組み合わせだけを選べる。
function checkVariants(document: CheckedDocument, context: Issues) {
  const components = new Map((document.components ?? []).map((component) => [component.id, component]));
  (document.components ?? []).forEach((component, index) => {
    const at = ["components", index];
    if ((component.properties === undefined) !== (component.variants === undefined)) {
      context.addIssue({ code: "custom", path: at, message: `属性と組み合わせは一緒に指定してください: ${component.id}` });
      return;
    }
    const properties = component.properties ?? [];
    const names = new Set<string>();
    properties.forEach((property, position) => {
      if (names.has(property.name)) context.addIssue({ code: "custom", path: [...at, "properties", position, "name"], message: `属性名が重複しています: ${property.name}` });
      names.add(property.name);
      if (new Set(property.values).size !== property.values.length) context.addIssue({ code: "custom", path: [...at, "properties", position, "values"], message: `属性の値が重複しています: ${property.name}` });
    });
    const combinations = new Set<string>();
    (component.variants ?? []).forEach((variant, position) => {
      const path = [...at, "variants", position, "values"];
      for (const key of Object.keys(variant.values)) {
        if (!names.has(key)) context.addIssue({ code: "custom", path: [...path, key], message: `属性が見つかりません: ${key}` });
      }
      for (const property of properties) {
        if (!Object.prototype.hasOwnProperty.call(variant.values, property.name)) context.addIssue({ code: "custom", path, message: `属性の値を指定してください: ${property.name}` });
        else if (!property.values.includes(variant.values[property.name])) context.addIssue({ code: "custom", path: [...path, property.name], message: `属性の値が見つかりません: ${property.name}=${variant.values[property.name]}` });
      }
      const combination = JSON.stringify(properties.map((property) => variant.values[property.name] ?? null));
      if (combinations.has(combination)) context.addIssue({ code: "custom", path, message: `組み合わせが重複しています: ${variantValuesText(variant.values)}` });
      combinations.add(combination);
    });
  });
  walkDocument(document, { leave({ node, path }) {
    const issue = node.type === "instance" ? variantSelectionIssue(components.get(node.componentRef), node.variant) : null;
    if (issue) context.addIssue({ code: "custom", path: [...path, "variant"], message: issue });
  } });
}

// 繰り返しの項目は定義の中の要素を指し、行の値は項目の名前で引く。
function checkRepeats(document: CheckedDocument, context: Issues) {
  const components = new Map((document.components ?? []).map((component) => [component.id, component]));
  walkDocument(document, { leave({ node, path }) {
    if (node.type !== "frame" || !node.repeat) return;
    const { repeat: value } = node;
    const issue = repeatIssue<AnyNode>(value, (ref) => components.get(ref)?.node);
    if (issue) context.addIssue({ code: "custom", path: [...path, "repeat", ...issue.path], message: issue.message });
    value.rows.forEach((row, index) => {
      const variantIssue = variantSelectionIssue(components.get(value.componentRef), rowVariant(value, row));
      if (variantIssue) context.addIssue({ code: "custom", path: [...path, "repeat", "rows", index], message: variantIssue });
    });
  } });
}

// メモはデザインの要素ではないので、文書の最上位にだけ置ける（フレーム・コンポーネント・slot の中には置けない）。
function checkNotes(document: CheckedDocument, context: Issues) {
  walkDocument(document, { enter({ node, path }) {
    if (node.type !== "note") return;
    // 最上位の要素の位置は ["children", 番号]。
    if (path.length > 2) context.addIssue({ code: "custom", path, message: `メモは文書の最上位にだけ置けます: ${node.name}` });
    if (node.flipX || node.flipY) context.addIssue({ code: "custom", path, message: `メモは反転できません: ${node.name}` });
    if (isSkewed({ ...node, rotation: 0 })) context.addIssue({ code: "custom", path, message: `メモは傾けられません: ${node.name}` });
    if (node.annotation !== undefined) context.addIssue({ code: "custom", path, message: `メモには注記を付けられません: ${node.name}` });
    if (node.interactions) context.addIssue({ code: "custom", path, message: `メモには操作を付けられません: ${node.name}` });
  } });
}

// 操作の指定は、文書にあるフレームか、切り替えるコンポーネントの定義にある組み合わせを指すものに限る。
function checkInteractions(document: CheckedDocument, context: Issues) {
  const components = document.components ?? [];
  const places = definitionInteractionPlaces<AnyNode>(components);
  const frameIds = destinationFrameIds<AnyNode>(document.children);
  walkDocument(document, { enter({ node, path, inDefinition }) {
    const place = (inDefinition ? places.get(node.id) : undefined) ?? placedInteraction<AnyNode>(node);
    for (const [trigger, action] of Object.entries(node.interactions ?? {})) {
      const issue = interactionIssue(action, place, frameIds, components);
      if (issue) context.addIssue({ code: "custom", path: [...path, "interactions", trigger], message: issue });
    }
  } });
}

// 参照先の変数があり、属性に合う種類かを確かめる。
function checkVariableRefs(refs: VariableRefs | undefined, path: IssuePath, variables: readonly Variable[], context: Issues) {
  for (const [target, ref] of Object.entries(refs ?? {})) {
    const at = [...path, target];
    const found = variables.find((item) => item.id === ref);
    if (!found) context.addIssue({ code: "custom", path: at, message: `変数が見つかりません: ${ref}` });
    else if (found.type !== VARIABLE_TARGET_RULES[target as VariableTarget].variableType) context.addIssue({ code: "custom", path: at, message: `${target} には${VARIABLE_TARGET_RULES[target as VariableTarget].variableType === "number" ? "数値" : "フォント"}の変数を参照してください: ${found.name}` });
    else if (target === "fontSize" && found.type === "number" && [found.value, ...Object.values(found.themes ?? {})].some((value) => value <= 0)) context.addIssue({ code: "custom", path: at, message: `文字サイズには正の値の変数を参照してください: ${found.name}` });
  }
}

// 変数の ID と名前、テーマごとの値のテーマ、フォントの書体を確かめ、要素の参照は種類に合う属性から、ある変数を指すものに限る。
function checkVariables(document: CheckedDocument, context: Issues) {
  const variables = document.variables ?? [];
  const ids = new Set<string>();
  const others = new Set((document.themes ?? []).slice(1));
  const families = new Set((document.fonts ?? []).map((font) => font.family));
  variables.forEach((item, index) => {
    if (ids.has(item.id)) context.addIssue({ code: "custom", path: ["variables", index, "id"], message: `ID が重複しています: ${item.id}` });
    ids.add(item.id);
    if (item.type === "number") {
      for (const theme of Object.keys(item.themes ?? {})) {
        if (!others.has(theme)) context.addIssue({ code: "custom", path: ["variables", index, "themes", theme], message: (document.themes ?? [])[0] === theme ? `最初のテーマの値は value に指定してください: ${theme}` : `テーマが見つかりません: ${theme}` });
      }
    } else if (!isBuiltinFontFamily(item.family) && !families.has(item.family)) {
      context.addIssue({ code: "custom", path: ["variables", index, "family"], message: `書体が見つかりません: ${item.family}` });
    }
  });
  walkDocument(document, { enter({ node, path }) {
    const allowed = variableTargetsOf(node.type);
    const refs = Object.entries(node.variableRefs ?? {});
    for (const [target] of refs) {
      if (!allowed.includes(target as VariableTarget)) context.addIssue({ code: "custom", path: [...path, "variableRefs", target], message: `${node.type} は ${target} に変数を参照できません` });
    }
    checkVariableRefs(Object.fromEntries(refs.filter(([target]) => allowed.includes(target as VariableTarget))), [...path, "variableRefs"], variables, context);
  } });
}

// 文字スタイルの ID・書体・変数の参照を確かめ、テキストからの参照はある文字スタイルに限る。
function checkTextStyles(document: CheckedDocument, context: Issues) {
  const styles = document.textStyles ?? [];
  const ids = new Set<string>();
  const families = new Set((document.fonts ?? []).map((font) => font.family));
  styles.forEach((style, index) => {
    const at = ["textStyles", index];
    if (ids.has(style.id)) context.addIssue({ code: "custom", path: [...at, "id"], message: `ID が重複しています: ${style.id}` });
    ids.add(style.id);
    if (!isBuiltinFontFamily(style.fontFamily) && !families.has(style.fontFamily)) context.addIssue({ code: "custom", path: [...at, "fontFamily"], message: `書体が見つかりません: ${style.fontFamily}` });
    checkVariableRefs(style.variableRefs, [...at, "variableRefs"], document.variables ?? [], context);
  });
  walkDocument(document, { enter({ node, path }) {
    if (node.type === "text" && node.textStyle && !ids.has(node.textStyle.id)) context.addIssue({ code: "custom", path: [...path, "textStyle", "id"], message: `文字スタイルが見つかりません: ${node.textStyle.id}` });
  } });
}

// アイコンの名前は、そのアイコン集にあるものに限る（描けない名前を黙って置かない）。
function checkIcons(document: CheckedDocument, context: Issues) {
  walkDocument(document, { enter({ node, path }) {
    if (node.type === "icon" && !hasIcon(node.library, node.icon)) context.addIssue({ code: "custom", path: [...path, "icon"], message: `アイコンが見つかりません: ${node.library}/${node.icon}` });
  } });
}

// 埋め込んだフォントの ID とファミリ名・太さの範囲を確かめ、テキストの書体は組み込みか埋め込んだファミリ名に限る。
function checkFonts(document: CheckedDocument, context: Issues) {
  const ids = new Set<string>();
  const faces = new Set<string>();
  const families = new Set<string>();
  (document.fonts ?? []).forEach((font, index) => {
    if (ids.has(font.id)) context.addIssue({ code: "custom", path: ["fonts", index, "id"], message: `ID が重複しています: ${font.id}` });
    ids.add(font.id);
    const nameIssue = fontFamilyNameIssue(font.family);
    if (nameIssue) context.addIssue({ code: "custom", path: ["fonts", index, "family"], message: nameIssue });
    const [min, max] = typeof font.weight === "number" ? [font.weight, font.weight] : font.weight;
    if (min > max) context.addIssue({ code: "custom", path: ["fonts", index, "weight"], message: "太さの範囲は最小から最大の順に指定してください" });
    const face = `${font.family}\u0000${font.style ?? "normal"}\u0000${min}\u0000${max}`;
    if (faces.has(face)) context.addIssue({ code: "custom", path: ["fonts", index], message: `同じファミリ・斜体・太さのフォントが重複しています: ${font.family}` });
    faces.add(face);
    families.add(font.family);
  });
  const known = (family: string) => isBuiltinFontFamily(family) || families.has(family);
  // 上書きと組み合わせの差分の書体は、重ねた結果の検証（overrideValueIssues）で確かめる。
  walkDocument(document, { enter({ node, path }) {
    if (node.type === "text" && node.style.fontFamily !== undefined && !known(node.style.fontFamily)) {
      context.addIssue({ code: "custom", path: [...path, "style", "fontFamily"], message: `書体が見つかりません: ${node.style.fontFamily}` });
    }
    if (node.type === "text") node.marks?.forEach((mark, index) => {
      if (mark.fontFamily !== undefined && !known(mark.fontFamily)) context.addIssue({ code: "custom", path: [...path, "marks", index, "fontFamily"], message: `書体が見つかりません: ${mark.fontFamily}` });
    });
  } });
}

// テーマ名は重複させない。パレット色のテーマごとの値は最初以外のテーマだけに持たせ、フレームのテーマは宣言済みの名前に限る。
function checkThemes(document: CheckedDocument, context: Issues) {
  const themes = document.themes ?? [];
  const seen = new Set<string>();
  themes.forEach((theme, index) => {
    if (seen.has(theme)) context.addIssue({ code: "custom", path: ["themes", index], message: `テーマ名が重複しています: ${theme}` });
    seen.add(theme);
  });
  const others = new Set(themes.slice(1));
  (document.palette ?? []).forEach((color, index) => {
    for (const theme of Object.keys(color.themes ?? {})) {
      if (!others.has(theme)) context.addIssue({ code: "custom", path: ["palette", index, "themes", theme], message: themes[0] === theme ? `最初のテーマの値は color に指定してください: ${theme}` : `テーマが見つかりません: ${theme}` });
    }
  });
  walkDocument(document, { enter({ node, path }) {
    if (node.type === "frame" && node.theme !== undefined && !seen.has(node.theme)) context.addIssue({ code: "custom", path: [...path, "theme"], message: `テーマが見つかりません: ${node.theme}` });
  } });
}

function checkUniquePaletteIds(document: CheckedDocument, context: Issues) {
  const seen = new Set<string>();
  (document.palette ?? []).forEach((color, index) => {
    if (seen.has(color.id)) context.addIssue({ code: "custom", path: ["palette", index, "id"], message: `ID が重複しています: ${color.id}` });
    seen.add(color.id);
  });
}

function checkSpacingReferences(document: CheckedDocument, context: Issues) {
  const ids = new Set<string>();
  (document.spacing ?? []).forEach((token, index) => {
    if (ids.has(token.id)) context.addIssue({ code: "custom", path: ["spacing", index, "id"], message: `ID が重複しています: ${token.id}` });
    ids.add(token.id);
  });
  walkDocument(document, { enter({ node, path }) {
    if (node.type !== "frame") return;
    for (const key of ["paddingRef", "gapRef"] as const) {
      if (node[key] !== undefined && !ids.has(node[key])) context.addIssue({ code: "custom", path: [...path, key], message: `余白値が見つかりません: ${node[key]}` });
    }
  } });
}

function checkComponentReferences(document: CheckedDocument, context: Issues) {
  const components = document.components ?? [];
  const componentIds = new Set(components.map((component) => component.id));
  walkDocument(document, { enter({ node, path }) {
    if (node.type === "instance" && !componentIds.has(node.componentRef)) {
      context.addIssue({ code: "custom", path: [...path, "componentRef"], message: `コンポーネント定義が見つかりません: ${node.componentRef}` });
    }
  } });

  const graph = new Map<string, Set<string>>();
  for (const component of components) graph.set(component.id, new Set());
  for (const component of components) {
    walkNode({ node: component.node, path: [], inDefinition: true }, { enter({ node }) {
      const reference = "componentRef" in node ? node.componentRef : "repeat" in node && node.repeat?.componentRef;
      if (reference && graph.has(reference)) graph.get(component.id)!.add(reference);
    } });
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function hasCycle(componentId: string): boolean {
    if (visiting.has(componentId)) return true;
    if (visited.has(componentId)) return false;
    visiting.add(componentId);
    for (const next of graph.get(componentId)!) if (hasCycle(next)) return true;
    visiting.delete(componentId);
    visited.add(componentId);
    return false;
  }
  for (const componentId of graph.keys()) {
    if (hasCycle(componentId)) {
      context.addIssue({ code: "custom", path: ["components"], message: "コンポーネントの循環参照があります" });
      return;
    }
  }
}

function checkPaletteReferences(document: CheckedDocument, context: Issues) {
  const ids = new Set((document.palette ?? []).map((item) => item.id));
  const visitColor = (value: unknown, path: (string | number)[]) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const ref = value as { type?: unknown; id?: unknown };
    if (ref.type !== "palette" || typeof ref.id !== "string" || ids.has(ref.id)) return;
    context.addIssue({ code: "custom", path: ["palette", ...path], message: `参照先のパレット色が見つかりません: ${ref.id}` });
  };
  const visitFill = (value: unknown, path: (string | number)[]) => {
    if (Array.isArray(value)) { value.forEach((item, index) => visitFill(item, [...path, index])); return; }
    if (!value || typeof value !== "object") return;
    const fill = value as { type?: unknown; stops?: unknown; color?: unknown; background?: unknown };
    if (fill.type === "palette") { visitColor(value, path); return; }
    if (fill.type === "pattern") {
      visitColor(fill.color, [...path, "color"]);
      visitColor(fill.background, [...path, "background"]);
    }
    if (Array.isArray(fill.stops)) {
      fill.stops.forEach((stop, index) => {
        if (stop && typeof stop === "object") visitColor((stop as { color?: unknown }).color, [...path, "stops", index, "color"]);
      });
    }
  };
  const visitStyle = (value: unknown, path: (string | number)[]) => {
    if (!value || typeof value !== "object") return;
    const style = value as Record<string, unknown>;
    if ("fill" in style) visitFill(style.fill, [...path, "fill"]);
    if ("stroke" in style && style.stroke && typeof style.stroke === "object") visitFill((style.stroke as { color?: unknown }).color, [...path, "stroke", "color"]);
    if ("border" in style && style.border && typeof style.border === "object") {
      for (const side of SIDES) {
        const edge = (style.border as Record<string, unknown>)[side];
        if (edge && typeof edge === "object") visitColor((edge as { color?: unknown }).color, [...path, "border", side, "color"]);
      }
    }
    if ("color" in style) visitFill(style.color, [...path, "color"]);
  };
  // 要素と上書きの差分は、色を持つ属性の形が同じ。
  const visitAttributes = (value: unknown, path: (string | number)[]) => {
    if (!value || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    if (Array.isArray(node.shadows)) {
      node.shadows.forEach((shadow, index) => { if (shadow && typeof shadow === "object") visitColor((shadow as { color?: unknown }).color, [...path, "shadows", index, "color"]); });
    }
    if (node.style) visitStyle(node.style, [...path, "style"]);
    if (Array.isArray(node.marks)) {
      node.marks.forEach((mark, index) => {
        if (mark && typeof mark === "object") visitColor((mark as { color?: unknown }).color, [...path, "marks", index, "color"]);
      });
    }
  };
  const visitOverrides = (overrides: Record<string, InstanceOverride> | undefined, path: (string | number)[]) => {
    for (const [key, override] of Object.entries(overrides ?? {})) visitAttributes(override, [...path, "overrides", key]);
  };
  walkDocument<AnyNode, ComponentLike>(document, {
    enter({ node, path }) {
      visitAttributes(node, path);
      if (node.type === "instance") visitOverrides(node.overrides, path);
    },
    leaveComponent(component, path) {
      component.variants?.forEach((variant, index) => visitOverrides(variant.overrides, [...path, "variants", index]));
    },
  });
}

// 保存形式と内部モデルの両方に掛ける検証。報告する問題はこの順に並ぶ。
// ページの ID は重複させない。ページを分けた文書では最上位のすべての要素をどれかのページに置き、中の要素にはページを持たせない。
function checkPages(document: CheckedDocument, context: Issues) {
  const ids = new Set<string>();
  document.pages?.forEach((item, index) => {
    if (ids.has(item.id)) context.addIssue({ code: "custom", path: ["pages", index, "id"], message: `ID が重複しています: ${item.id}` });
    ids.add(item.id);
  });
  walkDocument(document, { enter({ node, path }) {
    const at = [...path, "page"];
    const topLevel = path[0] === "children" && path.length === 2;
    if (!topLevel || !document.pages) { if (node.page !== undefined) context.addIssue({ code: "custom", path: at, message: "ページを持てるのは、ページを分けた文書の最上位の要素だけです" }); }
    else if (node.page === undefined) context.addIssue({ code: "custom", path: at, message: "要素を置くページを指定してください" });
    else if (!ids.has(node.page)) context.addIssue({ code: "custom", path: at, message: `ページが見つかりません: ${node.page}` });
  } });
}

const DOCUMENT_CHECKS: readonly ((document: CheckedDocument, context: Issues) => void)[] = [
  checkThemes, checkVariables, checkTextStyles, checkFonts, checkIcons, checkNotes, checkInteractions, checkOverrideKeys, checkVariants, checkSlots, checkRepeats,
  checkPages, checkChildren, checkUniquePaletteIds, checkDefinitions, checkComponentReferences, checkPaletteReferences, checkSpacingReferences,
];

function checkDocument(document: CheckedDocument, context: Issues) {
  for (const check of DOCUMENT_CHECKS) check(document, context);
}

/** @internal */
export const documentSchema = z.strictObject({ version: z.literal(1), children: z.array(nodeSchema), palette: z.array(paletteColor).optional(), spacing: z.array(spacingToken).optional(), components: z.array(componentDefinition).optional(), pages: z.array(page).min(1).optional(), themes: z.array(themeName).optional(), fonts: z.array(wireEmbeddedFont).optional(), variables: z.array(variable).optional(), textStyles: z.array(sharedTextStyle).optional() }).superRefine(checkDocument);

const internalGeometry = { page: id.optional(), variableRefs: variableRefs.optional(), x: coordinate, y: coordinate, width: dimension, height: dimension, rotation: coordinate, skewX: skew, skewY: skew, flipX: flip, flipY: flip, annotation: annotation.optional(), interactions: interactions.optional(), visible: z.boolean(), layoutPositioning: z.literal("absolute").optional(), pinnedEdge: z.enum(PINNED_EDGES).optional(), blendMode: z.enum(BLEND_MODES).optional(), grain: grain.optional(), opacity, shadows: z.array(normalizedShadow), blur, widthConstraint: sizeConstraint, heightConstraint: sizeConstraint, animations: z.array(normalizedAnimation) };
const internalNodeVariants = () => [
  z.strictObject({ id: nodeId, name, type: z.literal("rectangle"), ...internalGeometry, backdropBlur: backdropBlur.optional(), isMask: z.boolean(), style: normalizedBoxStyle }),
  z.strictObject({ id: nodeId, name, type: z.literal("ellipse"), ...internalGeometry, backdropBlur: backdropBlur.optional(), isMask: z.boolean(), style: normalizedShapeStyle }),
  z.strictObject({ id: nodeId, name, type: z.literal("path"), ...internalGeometry, backdropBlur: backdropBlur.optional(), isMask: z.literal(true).optional(), commands: vectorCommands, fillRule, style: normalizedPathStyle }),
  z.strictObject({ id: nodeId, name, type: z.literal("image"), ...internalGeometry, style: normalizedImageStyle, source: z.string().max(MAX_IMAGE_SOURCE_LENGTH).regex(IMAGE_SOURCE_PATTERN) }),
  z.strictObject({ id: nodeId, name, type: z.literal("icon"), ...internalGeometry, library: iconLibrary, icon: iconName, style: normalizedIconStyle }),
  z.strictObject({ id: nodeId, name, type: z.literal("frame"), ...internalGeometry, backdropBlur: backdropBlur.optional(), style: normalizedBoxStyle, clipContent: z.boolean(), layoutMode, padding: layoutPadding, gap: layoutGap, paddingRef: id.optional(), gapRef: id.optional(), layoutWrap: z.boolean(), rowGap: layoutGap.optional(), gridColumns: gridColumns.optional(), gridRowHeight: dimension.optional(), theme: themeName.optional(), slot: z.literal(true).optional(), repeat: repeat.optional(), alignItems: layoutAlignment, justifyContent: layoutJustify, children: z.array(internalNodeSchema) }),
  z.strictObject({ id: nodeId, name, type: z.literal("text"), ...internalGeometry, isMask: z.literal(true).optional(), content: z.string(), style: normalizedTextStyle, textStyle: textStyleUse.optional(), marks: z.array(textMark).optional() }),
  z.strictObject({ id: nodeId, name, type: z.literal("instance"), ...internalGeometry, componentRef: id, overrides: z.record(z.string(), instanceOverride), slots: z.record(z.string(), z.array(internalNodeSchema)).optional(), variant: variantValues.optional() }),
  z.strictObject({ id: nodeId, name, type: z.literal("note"), ...internalGeometry, content: z.string(), exportable: z.boolean() }),
] as const;
const internalNodeSchema: z.ZodType<DocumentNode> = z.lazy(() => z.discriminatedUnion("type", internalNodeVariants()));

/** 要素の種類ごとの、内部モデルの属性の名前。上書きできる属性を決め忘れていないかの検査に使う。 @internal */
export function internalNodeAttributes(): Record<DocumentNode["type"], string[]> {
  return Object.fromEntries(internalNodeVariants().map((variant) => [variant.shape.type.value, Object.keys(variant.shape)])) as Record<DocumentNode["type"], string[]>;
}

const internalComponentDefinition = z.strictObject({ id, name, node: internalNodeSchema, properties: z.array(componentProperty).min(1).optional(), variants: z.array(componentVariant).min(1).optional() });

const internalDocumentBase = z.strictObject({ version: z.literal(1), children: z.array(internalNodeSchema), palette: z.array(paletteColor), spacing: z.array(spacingToken), components: z.array(internalComponentDefinition), pages: z.array(page).min(1).optional(), themes: z.array(themeName).optional(), fonts: z.array(embeddedFont).optional(), variables: z.array(variable).optional(), textStyles: z.array(sharedTextStyle).optional() });
/** @internal */
export const internalDocumentSchema = internalDocumentBase.superRefine(checkDocument).superRefine(checkOverrideValues);

// 以前の版は同じ時刻にキーフレームを重ねて保存できた。開けなくならないよう、読み込むときに同じ時刻の最後の1つだけを残す。
function lastAtEachTime<T extends { time: number }>(keyframes: T[]): T[] {
  return keyframes.filter((keyframe, index) => keyframes[index + 1]?.time !== keyframe.time);
}

function normalizeOverrideKeyframes(override: InstanceOverride): InstanceOverride {
  const animations = z.array(animation).safeParse(override.animations);
  if (!animations.success) return override;
  return { ...override, animations: animations.data.map((item) => ({ ...item, tracks: item.tracks.map((track) => ({ ...track, keyframes: lastAtEachTime(track.keyframes) })) })) };
}

function normalizeAnimation(input: z.infer<typeof animation>): Animation {
  return {
    ...input,
    delay: input.delay ?? DEFAULT_ANIMATION_DELAY,
    repeat: input.repeat ?? DEFAULT_ANIMATION_REPEAT,
    tracks: input.tracks.map((track) => ({
      ...track,
      keyframes: lastAtEachTime(track.keyframes).map((keyframe) => ({ ...keyframe, easing: keyframe.easing ?? DEFAULT_EASING })),
    })),
  };
}

function normalizePadding(padding: z.infer<typeof wireLayoutPadding> | undefined): Padding {
  if (padding === undefined) return { ...DEFAULT_LAYOUT_PADDING };
  return typeof padding === "number" ? uniformPadding(padding) : { ...padding };
}

function normalizeNode(node: WireNode): DocumentNode {
  const common = {
    rotation: normalizeRotation(node.rotation ?? 0),
    visible: node.visible ?? true,
    opacity: node.opacity ?? 1,
    shadows: (node.shadows ?? []).map((shadow): Shadow => ({ kind: shadow.kind ?? DEFAULT_SHADOW_KIND, color: shadow.color, offsetX: shadow.offsetX, offsetY: shadow.offsetY, blur: shadow.blur, spread: shadow.spread ?? DEFAULT_SHADOW_SPREAD })),
    blur: node.blur ?? 0,
    widthConstraint: { ...(node.widthConstraint ?? DEFAULT_SIZE_CONSTRAINT) },
    heightConstraint: { ...(node.heightConstraint ?? DEFAULT_SIZE_CONSTRAINT) },
    animations: (node.animations ?? []).map(normalizeAnimation),
  };
  switch (node.type) {
    case "image": return {
      ...node, ...common,
      style: {
        fit: node.style.fit ?? DEFAULT_IMAGE_STYLE.fit,
        focalPoint: node.style.focalPoint ?? { ...DEFAULT_IMAGE_STYLE.focalPoint },
        cornerRadii: node.style.cornerRadii ?? { ...ZERO_CORNER_RADII },
        filters: { ...DEFAULT_IMAGE_FILTERS, ...node.style.filters },
      },
    };
    case "text": return {
      ...node, ...common,
      style: {
        ...node.style,
        fontFamily: node.style.fontFamily ?? DEFAULT_TEXT_STYLE.fontFamily,
        fontWeight: node.style.fontWeight ?? DEFAULT_TEXT_STYLE.fontWeight,
        lineHeight: node.style.lineHeight ?? DEFAULT_TEXT_STYLE.lineHeight,
        letterSpacing: node.style.letterSpacing ?? DEFAULT_TEXT_STYLE.letterSpacing,
        writingMode: node.style.writingMode ?? DEFAULT_TEXT_STYLE.writingMode,
        verticalAlign: node.style.verticalAlign ?? DEFAULT_TEXT_STYLE.verticalAlign,
        stroke: node.style.stroke ?? null,
      },
    };
    case "icon": return {
      ...node, ...common,
      style: { color: node.style?.color ?? DEFAULT_ICON_STYLE.color, strokeWidth: node.style?.strokeWidth ?? DEFAULT_ICON_STYLE.strokeWidth },
    };
    case "ellipse": return {
      ...node, ...common, isMask: node.isMask ?? false,
      style: { ...node.style, stroke: canonicalStroke(node.style.stroke ?? null, "ellipse") },
    };
    case "path": return {
      ...node, ...common, fillRule: node.fillRule ?? DEFAULT_PATH_FILL_RULE,
      style: { ...node.style, stroke: canonicalStroke(node.style.stroke ?? null, "path") },
    };
    case "rectangle": return {
      ...node, ...common, isMask: node.isMask ?? false, style: normalizeBoxStyle(node.style),
    };
    case "frame": return {
      ...node, ...common, style: normalizeBoxStyle(node.style),
      clipContent: node.clipContent ?? true,
      layoutMode: node.layoutMode ?? DEFAULT_LAYOUT_MODE,
      padding: normalizePadding(node.padding),
      gap: node.gap ?? DEFAULT_LAYOUT_GAP,
      layoutWrap: node.layoutWrap ?? false,
      alignItems: node.alignItems ?? DEFAULT_LAYOUT_ALIGNMENT,
      justifyContent: node.justifyContent ?? DEFAULT_LAYOUT_JUSTIFY,
      children: node.children.map(normalizeNode),
    };
    case "note": return { ...node, ...common, exportable: node.exportable ?? false };
    case "instance": {
      const { slots, ...rest } = node;
      const entries = Object.entries(slots ?? {});
      return { ...rest, ...common, overrides: normalizeOverrides(node.overrides),
        ...(entries.length === 0 ? {} : { slots: Object.fromEntries(entries.map(([key, nodes]) => [key, nodes.map(normalizeNode)])) }) };
    }
  }
}

function normalizeBoxStyle(style: z.infer<typeof boxStyle>) {
  return {
    ...style, stroke: canonicalStroke(style.stroke ?? null, "rectangle"),
    cornerRadii: style.cornerRadii ?? { ...ZERO_CORNER_RADII }, border: style.border ?? {},
  };
}

function compactSize(key: "widthConstraint" | "heightConstraint", constraint: SizeConstraint) {
  if (constraint.mode === "fixed" && constraint.min === undefined && constraint.max === undefined) return {};
  return { [key]: { mode: constraint.mode, ...(constraint.min === undefined ? {} : { min: constraint.min }), ...(constraint.max === undefined ? {} : { max: constraint.max }) } };
}

function compactAnimation(input: Animation): z.infer<typeof animation> {
  return {
    id: input.id, name: input.name, trigger: input.trigger, duration: input.duration,
    ...(input.delay === DEFAULT_ANIMATION_DELAY ? {} : { delay: input.delay }),
    ...(input.repeat === DEFAULT_ANIMATION_REPEAT ? {} : { repeat: input.repeat }),
    tracks: input.tracks.map((track) => ({
      property: track.property,
      keyframes: track.keyframes.map((keyframe) => ({
        time: keyframe.time, value: keyframe.value,
        ...(keyframe.easing === DEFAULT_EASING ? {} : { easing: keyframe.easing }),
      })),
    })),
  };
}

// 内部モデルは呼び出し前に検証済み。ここでは値を修復せず、既定値だけを省略する。
function compactCommonFields(node: DocumentNode): WireCommonFields {
  const rotation = normalizeRotation(node.rotation);
  return {
    id: node.id, name: node.name, x: node.x, y: node.y, width: node.width, height: node.height,
    ...(node.page === undefined ? {} : { page: node.page }),
    ...(node.variableRefs && Object.keys(node.variableRefs).length > 0 ? { variableRefs: node.variableRefs } : {}),
    ...(rotation === 0 ? {} : { rotation }),
    ...skewAttributes(node.skewX ?? 0, node.skewY ?? 0),
    ...(node.flipX ? { flipX: true as const } : {}),
    ...(node.flipY ? { flipY: true as const } : {}),
    ...(node.annotation !== undefined ? { annotation: node.annotation } : {}),
    ...(node.interactions ? { interactions: node.interactions } : {}),
    ...(node.visible ? {} : { visible: false }),
    ...(node.layoutPositioning === "absolute" ? { layoutPositioning: "absolute" as const } : {}),
    ...(node.pinnedEdge ? { pinnedEdge: node.pinnedEdge } : {}),
    ...(node.blendMode ? { blendMode: node.blendMode } : {}),
    ...(node.grain ? { grain: node.grain } : {}),
    ...(node.opacity === 1 ? {} : { opacity: node.opacity }),
    ...(node.shadows.length === 0 ? {} : { shadows: node.shadows.map(({ kind, spread, ...rest }) => ({ ...(kind === "inner" ? { kind } : {}), ...rest, ...(spread === 0 ? {} : { spread }) })) }),
    ...(node.blur === 0 ? {} : { blur: node.blur }),
    ...compactSize("widthConstraint", node.widthConstraint),
    ...compactSize("heightConstraint", node.heightConstraint),
    ...(node.animations.length === 0 ? {} : { animations: node.animations.map(compactAnimation) }),
  };
}

function compactPathStyle(style: z.infer<typeof normalizedPathStyle>): z.infer<typeof pathStyle> {
  return { fill: style.fill, ...(style.stroke === null ? {} : { stroke: canonicalStroke(style.stroke, "path") }) };
}

const isPadding = (value: unknown): value is Padding =>
  typeof value === "object" && value !== null && SIDES.every((side) => typeof (value as Record<string, unknown>)[side] === "number");

// 上書きでは既定値も明示するので省かない。余白の書き方だけ、要素と同じく4辺が同じなら数値にする。
function normalizeOverrides(overrides: Record<string, z.infer<typeof wireInstanceOverride>> | undefined): Record<string, InstanceOverride> {
  return Object.fromEntries(Object.entries(overrides ?? {}).map(([key, override]) =>
    [key, typeof override.padding === "number" ? { ...override, padding: uniformPadding(override.padding) } : override]));
}

function compactOverrides(overrides: Record<string, InstanceOverride>): Record<string, z.infer<typeof wireInstanceOverride>> {
  return Object.fromEntries(Object.entries(overrides).map(([key, override]) =>
    [key, isPadding(override.padding) ? { ...override, padding: compactPadding(override.padding) } : override]));
}

function normalizeComponent(component: WireComponentDefinition): ComponentDefinition {
  return {
    id: component.id, name: component.name, node: normalizeNode(component.node),
    ...(component.properties ? { properties: component.properties.map((property) => ({ name: property.name, values: [...property.values] })) } : {}),
    ...(component.variants ? { variants: component.variants.map((variant) => ({ values: { ...variant.values }, overrides: normalizeOverrides(variant.overrides) })) } : {}),
  };
}

function compactComponent(component: ComponentDefinition): WireComponentDefinition {
  return {
    id: component.id, name: component.name, node: compactNode(component.node),
    ...(component.properties ? { properties: component.properties } : {}),
    ...(component.variants ? { variants: component.variants.map((variant) => ({ values: variant.values,
      ...(Object.keys(variant.overrides).length === 0 ? {} : { overrides: compactOverrides(variant.overrides) }) })) } : {}),
  };
}


function compactShapeStyle(style: z.infer<typeof normalizedShapeStyle>): z.infer<typeof shapeStyle> {
  return { fill: style.fill, ...(style.stroke === null ? {} : { stroke: canonicalStroke(style.stroke, "rectangle") }) };
}

function compactBoxStyle(style: z.infer<typeof normalizedBoxStyle>): z.infer<typeof boxStyle> {
  return {
    ...compactShapeStyle(style),
    ...(Object.values(style.cornerRadii).some((value) => value !== 0) ? { cornerRadii: style.cornerRadii } : {}),
    ...(Object.keys(style.border).length ? { border: style.border } : {}),
  };
}

function compactImageStyle(style: z.infer<typeof normalizedImageStyle>): z.infer<typeof imageStyle> {
  const filters = Object.fromEntries(Object.entries(style.filters)
    .filter(([key, value]) => value !== DEFAULT_IMAGE_FILTERS[key as keyof typeof DEFAULT_IMAGE_FILTERS]));
  return {
    ...(style.fit === DEFAULT_IMAGE_STYLE.fit ? {} : { fit: style.fit }),
    ...(style.focalPoint.x === DEFAULT_IMAGE_STYLE.focalPoint.x && style.focalPoint.y === DEFAULT_IMAGE_STYLE.focalPoint.y
      ? {} : { focalPoint: style.focalPoint }),
    ...(Object.values(style.cornerRadii).some((value) => value !== 0) ? { cornerRadii: style.cornerRadii } : {}),
    ...(Object.keys(filters).length ? { filters } : {}),
  };
}

function compactTextStyle(style: z.infer<typeof normalizedTextStyle>): z.infer<typeof textStyle> {
  const { fontFamily, fontWeight, lineHeight, letterSpacing, writingMode, verticalAlign, stroke: line, ...required } = style;
  return { ...required,
      ...(fontFamily === DEFAULT_TEXT_STYLE.fontFamily ? {} : { fontFamily }),
      ...(fontWeight === DEFAULT_TEXT_STYLE.fontWeight ? {} : { fontWeight }),
      ...(lineHeight === DEFAULT_TEXT_STYLE.lineHeight ? {} : { lineHeight }),
      ...(letterSpacing === DEFAULT_TEXT_STYLE.letterSpacing ? {} : { letterSpacing }),
      ...(writingMode === DEFAULT_TEXT_STYLE.writingMode ? {} : { writingMode }),
      ...(verticalAlign === DEFAULT_TEXT_STYLE.verticalAlign ? {} : { verticalAlign }),
      ...(line === null ? {} : { stroke: line }),
  };
}

function compactBackdropBlur({ backdropBlur: blur }: { backdropBlur?: number }) {
  return blur === undefined ? {} : { backdropBlur: blur };
}

function compactNode(node: DocumentNode): WireNode {
  const common = compactCommonFields(node);
  switch (node.type) {
    case "image": return { ...common, type: "image", source: node.source, style: compactImageStyle(node.style) };
    case "text": return {
      ...common, type: "text", content: node.content, style: compactTextStyle(node.style), ...(node.textStyle ? { textStyle: node.textStyle } : {}), ...(node.isMask ? { isMask: true } : {}),
      ...(node.marks === undefined ? {} : { marks: node.marks }),
    };
    case "icon": {
      const style = {
        ...(node.style.color === DEFAULT_ICON_STYLE.color ? {} : { color: node.style.color }),
        ...(node.style.strokeWidth === DEFAULT_ICON_STYLE.strokeWidth ? {} : { strokeWidth: node.style.strokeWidth }),
      };
      return { ...common, type: "icon", library: node.library, icon: node.icon, ...(Object.keys(style).length === 0 ? {} : { style }) };
    }
    case "path": return {
      ...common, type: "path", ...compactBackdropBlur(node), commands: node.commands, style: compactPathStyle(node.style), ...(node.isMask ? { isMask: true } : {}),
      ...(node.fillRule === DEFAULT_PATH_FILL_RULE ? {} : { fillRule: node.fillRule }),
    };
    case "ellipse": return {
      ...common, type: "ellipse", ...compactBackdropBlur(node), style: compactShapeStyle(node.style), ...(node.isMask ? { isMask: true } : {}),
    };
    case "rectangle": return {
      ...common, type: "rectangle", ...compactBackdropBlur(node), style: compactBoxStyle(node.style), ...(node.isMask ? { isMask: true } : {}),
    };
    case "frame": return {
      ...common, type: "frame", ...compactBackdropBlur(node), style: compactBoxStyle(node.style),
      ...(node.clipContent ? {} : { clipContent: false }),
      ...(node.layoutMode === DEFAULT_LAYOUT_MODE ? {} : { layoutMode: node.layoutMode }),
      ...(compactPadding(node.padding) === 0 ? {} : { padding: compactPadding(node.padding) }),
      ...(node.gap === DEFAULT_LAYOUT_GAP ? {} : { gap: node.gap }),
      ...(node.paddingRef === undefined ? {} : { paddingRef: node.paddingRef }),
      ...(node.gapRef === undefined ? {} : { gapRef: node.gapRef }),
      ...(node.layoutWrap ? { layoutWrap: true as const } : {}),
      ...(node.rowGap === undefined ? {} : { rowGap: node.rowGap }),
      ...(node.gridColumns === undefined ? {} : { gridColumns: node.gridColumns }),
      ...(node.gridRowHeight === undefined ? {} : { gridRowHeight: node.gridRowHeight }),
      ...(node.theme === undefined ? {} : { theme: node.theme }),
      ...(node.slot ? { slot: true as const } : {}),
      ...(node.repeat ? { repeat: node.repeat } : {}),
      ...(node.alignItems === DEFAULT_LAYOUT_ALIGNMENT ? {} : { alignItems: node.alignItems }),
      ...(node.justifyContent === DEFAULT_LAYOUT_JUSTIFY ? {} : { justifyContent: node.justifyContent }),
      children: node.children.map(compactNode),
    };
    case "note": return { ...common, type: "note", content: node.content, ...(node.exportable ? { exportable: true as const } : {}) };
    case "instance": return {
      ...common, type: "instance", componentRef: node.componentRef,
      ...(Object.keys(node.overrides).length === 0 ? {} : { overrides: compactOverrides(node.overrides) }),
      ...(node.slots && Object.keys(node.slots).length > 0 ? { slots: Object.fromEntries(Object.entries(node.slots).map(([key, nodes]) => [key, nodes.map(compactNode)])) } : {}),
      ...(node.variant === undefined ? {} : { variant: node.variant }),
    };
  }
}

/** 子の並びと入れ子の上書き・slot の中身を除いた、要素そのもの。 */
function withoutContents(node: DocumentNode): DocumentNode {
  if (node.type === "frame") {
    const { repeat: _repeat, ...frame } = node;
    return { ...frame, children: [] };
  }
  if (node.type !== "instance") return node;
  const { slots: _slots, ...rest } = node;
  return { ...rest, overrides: {} };
}

/**
 * 上書きを定義の要素へ重ねた結果が、要素として正しいかを確かめる。範囲・組み合わせの規則と、
 * 文書の中の参照（テーマ・変数・共通余白・パレット色・書体・アイコン）は要素と同じ検証に通す。`path` は重ねた要素の中の位置。
 */
export function overrideValueIssues(document: Document, target: DocumentNode, override: InstanceOverride): OverrideIssue[] {
  if (typeof override !== "object" || override === null || Array.isArray(override)) return [{ path: [], message: "上書きはオブジェクトで指定してください" }];
  const excluded = excludedOverrideKeys(target.type, override);
  if (excluded.length > 0) return [{ path: [], message: `${target.type} には上書きできない属性です: ${excluded.join(", ")}` }];
  // 子の並びと入れ子の上書きは上書きの対象外なので、重ねた要素だけを確かめる。
  const node = withoutContents(applyOverride(target, override));
  const parsed = internalNodeSchema.safeParse(node);
  if (!parsed.success) return parsed.error.issues.map((issue) => ({ path: issue.path.filter((key): key is string | number => typeof key !== "symbol"), message: issue.message }));
  const issues: OverrideIssue[] = [];
  const context: Issues = { addIssue(issue: { path: IssuePath; message: string }) {
    // 文書全体の項目（パレット・変数の一覧など）の問題は文書そのものの検証で扱うので、要素の中の問題だけを集める。
    const at = issue.path[0] === "palette" ? issue.path.slice(1) : issue.path;
    if (at[0] === "children" && at[1] === 0) issues.push({ path: at.slice(2), message: issue.message });
  } };
  const probe: CheckedDocument = { children: [node], palette: document.palette, spacing: document.spacing, components: [], themes: document.themes, fonts: document.fonts, variables: document.variables, textStyles: document.textStyles };
  for (const check of [checkThemes, checkVariables, checkTextStyles, checkFonts, checkIcons, checkPaletteReferences, checkSpacingReferences]) check(probe, context);
  checkTextMarks({ node, path: ["children", 0], inDefinition: false }, context);
  const place = definitionInteractionPlaces(document.components).get(target.id);
  if (node.interactions && place) {
    const frameIds = destinationFrameIds(document.children);
    for (const [trigger, action] of Object.entries(node.interactions)) {
      const issue = interactionIssue(action, place, frameIds, document.components);
      if (issue) issues.push({ path: ["interactions", trigger], message: issue });
    }
  }
  // 入れ子のインスタンスの組み合わせは、その定義にある組み合わせに限る。
  if (node.type === "instance") {
    const issue = variantSelectionIssue(document.components.find((component) => component.id === node.componentRef), node.variant);
    if (issue) issues.push({ path: ["variant"], message: issue });
  }
  return issues;
}

/**
 * 文書のすべてのインスタンスの上書きと、コンポーネントの組み合わせの差分について、重ねた結果を確かめる。
 * `path` は文書の中の上書きの位置から始まる。
 */
function documentOverrideIssues(document: Document): OverrideIssue[] {
  const issues: OverrideIssue[] = [];
  walkOverrides<DocumentNode, ComponentDefinition>(document, ({ override, path, target, root }) => {
    // 指す先の間違いは checkOverrideKeys が報告する。
    if (!target || root) return;
    for (const issue of overrideValueIssues(document, target, override)) issues.push({ path: [...path, ...issue.path], message: issue.message });
  });
  return issues;
}

function checkOverrideValues(document: z.infer<typeof internalDocumentBase>, context: Issues) {
  for (const issue of documentOverrideIssues(document as Document)) context.addIssue({ code: "custom", path: issue.path, message: issue.message });
}

const parseJson = Result.fn({
  try: (json: string): unknown => JSON.parse(json),
  catch: (error): readonly ValidationIssue[] => [{ message: `JSON を読み取れません: ${errorMessage(error)}` }],
});

export function parseDocument(json: string): Result.Result<Document, readonly ValidationIssue[]> {
  const parsed = parseJson(json);
  if (Result.isFailure(parsed)) return parsed;
  const validated = Result.parse(documentSchema, parsed.value);
  if (Result.isFailure(validated)) return validated;
  const document = mapDocumentOverrides({
    version: 1 as const,
    children: validated.value.children.map(normalizeNode),
    palette: validated.value.palette ?? [],
    spacing: validated.value.spacing ?? [],
    components: (validated.value.components ?? []).map(normalizeComponent),
    ...(validated.value.pages ? { pages: validated.value.pages } : {}),
    ...(validated.value.themes?.length ? { themes: validated.value.themes } : {}),
    ...(validated.value.fonts?.length ? { fonts: validated.value.fonts.map((font): EmbeddedFont => ({
      id: font.id, family: font.family, style: font.style ?? "normal",
      weight: typeof font.weight === "number" ? [font.weight, font.weight] : [font.weight[0], font.weight[1]], source: font.source })) } : {}),
    ...(validated.value.variables?.length ? { variables: validated.value.variables } : {}),
    ...(validated.value.textStyles?.length ? { textStyles: validated.value.textStyles } : {}),
  }, normalizeOverrideKeyframes);
  const overrideIssues = documentOverrideIssues(document);
  if (overrideIssues.length > 0) return Result.fail(overrideIssues);
  return Result.succeed(document);
}

export function serializeDocument(document: Document): Result.Result<string, readonly ValidationIssue[]> {
  const parsed = Result.parse(internalDocumentSchema, document);
  if (Result.isFailure(parsed)) return parsed;
  const wire = Result.parse(documentSchema, {
    version: 1,
    children: parsed.value.children.map(compactNode),
    ...(parsed.value.palette.length === 0 ? {} : { palette: parsed.value.palette }),
    ...(parsed.value.spacing.length === 0 ? {} : { spacing: parsed.value.spacing }),
    ...(parsed.value.components.length === 0 ? {} : { components: parsed.value.components.map(compactComponent) }),
    ...(parsed.value.pages ? { pages: parsed.value.pages } : {}),
    ...(parsed.value.themes?.length ? { themes: parsed.value.themes } : {}),
    ...(parsed.value.fonts?.length ? { fonts: parsed.value.fonts.map((font) => ({
      id: font.id, family: font.family, ...(font.style === "normal" ? {} : { style: font.style }),
      weight: font.weight[0] === font.weight[1] ? font.weight[0] : font.weight, source: font.source })) } : {}),
    ...(parsed.value.variables?.length ? { variables: parsed.value.variables } : {}),
    ...(parsed.value.textStyles?.length ? { textStyles: parsed.value.textStyles } : {}),
  });
  if (Result.isFailure(wire)) return wire;
  return Result.succeed(JSON.stringify(wire.value, null, 2));
}
