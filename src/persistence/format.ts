import { Result } from "@praha/byethrow";
import { z } from "zod";

import { canonicalStroke } from "@/document/stroke.ts";
import { errorMessage } from "@/document/errors.ts";
import { findVariant } from "@/document/instances.ts";
import { hasIcon } from "@/document/iconLibrary.ts";
import { normalizeRotation } from "@/document/transform.ts";
import { strokeDashIssue } from "@/document/strokeDash.ts";
import { textMarkIssue } from "@/document/textMarks.ts";
import type { ValidationIssue } from "@/document/issues.ts";
import { ANIMATABLE_PROPERTIES, type Animation, ANIMATION_TRIGGERS, type ComponentDefinition, DEFAULT_ANIMATION_DELAY, DEFAULT_ANIMATION_REPEAT, DEFAULT_EASING, DEFAULT_ICON_STYLE, DEFAULT_IMAGE_FILTERS, DEFAULT_IMAGE_STYLE, DEFAULT_LAYOUT_ALIGNMENT, DEFAULT_LAYOUT_GAP, DEFAULT_LAYOUT_JUSTIFY, DEFAULT_LAYOUT_MODE, DEFAULT_LAYOUT_PADDING, DEFAULT_SHADOW_KIND, DEFAULT_SHADOW_SPREAD, DEFAULT_SIZE_CONSTRAINT, DEFAULT_TEXT_STYLE, type Document, type DocumentNode, EASINGS, type EmbeddedFont, FONT_SOURCE_PATTERN, FONT_STYLES, HEX_COLOR_PATTERN, ICON_LIBRARIES, IMAGE_SOURCE_PATTERN, type InstanceOverride, LAYOUT_ALIGNMENTS, LAYOUT_JUSTIFIES, LAYOUT_MODES, MAX_FONT_SOURCE_LENGTH, MAX_IMAGE_SOURCE_LENGTH, type Padding, type PaletteColor, type Shadow, SHADOW_KINDS, SIZE_MODES, type SizeConstraint, type SpacingToken, STROKE_CAPS, STROKE_JOINS, type Variable, VARIABLE_TARGETS, type VariableTarget, ZERO_CORNER_RADII } from "@/document/types.ts";
import { applyOverride, excludedOverrideKeys, type OverrideIssue } from "@/document/overrides.ts";
import { childGroups, childNodes } from "@/document/childGroups.ts";
import { compactPadding, uniformPadding } from "@/document/padding.ts";
import { fontFamilyNameIssue, isBuiltinFontFamily } from "@/document/fonts.ts";
import { MAX_PATH_COMMANDS, vectorPathIssue } from "@/document/vectorPath.ts";
import { OVERRIDE_PATH_SEPARATOR, overrideTarget, pointsToDefinitionRoot } from "@/document/overridePath.ts";
import { TARGET_VARIABLE_TYPE, variableTargetsOf } from "@/document/variables.ts";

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
const paletteColor = z.strictObject({ id, name, color: hexColor, themes: z.record(themeName, hexColor).optional() });
const spacingToken = z.strictObject({ id, name, value: z.number().finite().nonnegative() });
// 影。保存時は外側（kind: "outer"）と広がり 0 を省く。
const wireShadow = z.strictObject({ kind: z.literal("inner").optional(), color, offsetX: coordinate, offsetY: coordinate, blur: z.number().finite().nonnegative(), spread: coordinate.optional() });
const normalizedShadow = z.strictObject({ kind: z.enum(SHADOW_KINDS), color, offsetX: coordinate, offsetY: coordinate, blur: z.number().finite().nonnegative(), spread: coordinate });
const blur = z.number().finite().nonnegative();
const sizeMode = z.enum(SIZE_MODES);
const sizeConstraint = z.strictObject({ mode: sizeMode, min: dimension.optional(), max: dimension.optional() })
  .refine((value) => value.min === undefined || value.max === undefined || value.min <= value.max, "最小値は最大値以下にしてください");
const layoutMode = z.enum(LAYOUT_MODES);
const layoutAlignment = z.enum(LAYOUT_ALIGNMENTS);
const layoutJustify = z.enum(LAYOUT_JUSTIFIES);
const paddingValue = z.number().finite().nonnegative();
// 内部では常に4辺を持つ。保存形式では、4辺が同じなら1つの数値（全辺共通）に畳む。
const layoutPadding = z.strictObject({ top: paddingValue, right: paddingValue, bottom: paddingValue, left: paddingValue });
const wireLayoutPadding = z.union([paddingValue, layoutPadding]);
const layoutGap = z.number().finite().nonnegative();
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
  .refine((track) => track.keyframes.every((item, index) => index === 0 || track.keyframes[index - 1].time <= item.time), "キーフレームを時刻順に指定してください");
const normalizedAnimation = z.strictObject({ id, name, trigger: animationTrigger, duration: dimension, delay: animationTime, repeat: z.number().int().positive(), tracks: z.array(normalizedAnimationTrack).min(1) })
  .refine((value) => new Set(value.tracks.map((track) => track.property)).size === value.tracks.length, "同じ属性のトラックを複数指定できません");
// 属性ごとに参照する変数の ID。参照先があり、種類と属性が合うかは checkVariables で確かめる。
const variableRefs = z.strictObject(Object.fromEntries(VARIABLE_TARGETS.map((target) => [target, id.optional()])) as Record<VariableTarget, z.ZodOptional<typeof id>>);
// 反転は裏返した向きだけを true で持つ。false は書かない（既定値の表し方を1つにする）。
const flip = z.literal(true).optional();
// 注記は空でない文字列。注記がなければ属性ごと省く（空文字で「なし」を表さない）。
const annotation = z.string().min(1, "注記に空文字は指定できません");
const wireGeometry = { ...geometry, flipX: flip, flipY: flip, annotation: annotation.optional(), variableRefs: variableRefs.optional(), visible: z.boolean().optional(), layoutPositioning: z.literal("absolute").optional(), shadows: z.array(wireShadow).optional(), blur: blur.optional(), widthConstraint: sizeConstraint.optional(), heightConstraint: sizeConstraint.optional(), animations: z.array(animation).optional() };
const unit = z.number().finite().min(0).max(1);
const point = z.strictObject({ x: unit, y: unit });
const stop = z.strictObject({ position: unit, color });
const stops = z.array(stop).min(2).refine((items) => items.every((item, index) => index === 0 || items[index - 1].position <= item.position), "色ストップを位置順に指定してください");
const linearFill = z.strictObject({ type: z.literal("linear"), start: point, end: point, stops })
  .refine((value) => value.start.x !== value.end.x || value.start.y !== value.end.y, "方向の始点と終点は異なる位置にしてください");
const radialFill = z.strictObject({ type: z.literal("radial"), center: point, radius: unit.positive(), stops });
const fill = z.union([color, linearFill, radialFill]).nullable();
const textMark = z.strictObject({ start: z.number().int().nonnegative(), end: z.number().int().positive(), color: color.optional(),
  fontWeight: z.number().int().min(100).max(900).refine((value) => value % 100 === 0).optional(),
  underline: z.literal(true).optional(), code: z.literal(true).optional() });
const radius = z.number().finite().nonnegative();
const cornerRadii = z.strictObject({ topLeft: radius, topRight: radius, bottomRight: radius, bottomLeft: radius });
const strokeDash = z.array(z.number()).superRefine((value, context) => {
  const issue = strokeDashIssue(value);
  if (issue) context.addIssue({ code: "custom", message: issue });
});
const stroke = z.strictObject({ color, width: radius, dash: strokeDash.optional() }).nullable();
const shapeStyle = z.strictObject({ fill, stroke: stroke.optional() });
const normalizedShapeStyle = z.strictObject({ fill, stroke });
// パスの線だけが端と角の形を持てる。矩形・楕円・フレームの線は閉じた内側線なので持たない（strictObject で拒否する）。
const pathStroke = z.strictObject({ color, width: radius, dash: strokeDash.optional(), cap: z.enum(STROKE_CAPS).optional(), join: z.enum(STROKE_JOINS).optional() }).nullable();
const pathStyle = z.strictObject({ fill, stroke: pathStroke.optional() });
const normalizedPathStyle = z.strictObject({ fill, stroke: pathStroke });
const vectorCommand = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("move"), x: coordinate, y: coordinate }),
  z.strictObject({ kind: z.literal("line"), x: coordinate, y: coordinate }),
  z.strictObject({ kind: z.literal("cubic"), x1: coordinate, y1: coordinate, x2: coordinate, y2: coordinate, x: coordinate, y: coordinate }),
  z.strictObject({ kind: z.literal("close") }),
]);
const vectorCommands = z.array(vectorCommand).min(2).max(MAX_PATH_COMMANDS)
  .refine((value) => vectorPathIssue(value, "nonzero") === null, "パス命令の順序が不正です");
const fillRule = z.enum(["nonzero", "evenodd"]);
const borderEdge = z.strictObject({ color, width: radius });
const border = z.strictObject({ top: borderEdge.optional(), right: borderEdge.optional(), bottom: borderEdge.optional(), left: borderEdge.optional() });
const compatibleBorder = (style: { border?: z.infer<typeof border>; cornerRadii?: z.infer<typeof cornerRadii> }) =>
  !style.border || Object.keys(style.border).length === 0 || !style.cornerRadii || Object.values(style.cornerRadii).every((value) => value === 0);
const boxStyle = z.strictObject({ ...shapeStyle.shape, cornerRadii: cornerRadii.optional(), border: border.optional() }).refine(
  compatibleBorder,
  { message: "辺線と角丸は併用できません", path: ["border"] },
);
const normalizedBoxStyle = z.strictObject({ ...normalizedShapeStyle.shape, cornerRadii, border }).refine(
  compatibleBorder, { message: "辺線と角丸は併用できません", path: ["border"] },
);
const fontWeight = z.number().int().min(100).max(900).refine((value) => value % 100 === 0);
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
  z.strictObject({ id, name, type: z.literal("number"), value: variableValue, themes: z.record(themeName, variableValue).optional() }),
  z.strictObject({ id, name, type: z.literal("font"), family: fontFamily, weight: fontWeight }),
]);
const lineHeight = z.number().finite().positive();
const textStyleBase = { fontSize: z.number().finite().positive(), color, textAlign: z.enum(["left", "center", "right"]) };
const textStyle = z.strictObject({ ...textStyleBase, fontFamily: fontFamily.optional(), fontWeight: fontWeight.optional(), lineHeight: lineHeight.optional(), letterSpacing: coordinate.optional() });
const normalizedTextStyle = z.strictObject({ ...textStyleBase, fontFamily, fontWeight, lineHeight, letterSpacing: coordinate });
const intensity = z.number().finite().min(0).max(1);
const filterFields = { brightness: radius, contrast: radius, saturate: radius, grayscale: intensity, sepia: intensity, hueRotate: coordinate };
const imageFilters = z.strictObject({ brightness: radius.optional(), contrast: radius.optional(), saturate: radius.optional(), grayscale: intensity.optional(), sepia: intensity.optional(), hueRotate: coordinate.optional() });
const normalizedImageFilters = z.strictObject(filterFields);
const fit = z.enum(["cover", "contain", "fill"]);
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
  theme?: string;
  alignItems?: z.infer<typeof layoutAlignment>;
  justifyContent?: z.infer<typeof layoutJustify>;
};
export type WireNode = WireCommonFields & (
  | { type: "rectangle"; style: z.infer<typeof boxStyle>; isMask?: true }
  | { type: "ellipse"; style: z.infer<typeof shapeStyle>; isMask?: true }
  | { type: "path"; style: z.infer<typeof pathStyle>; commands: z.infer<typeof vectorCommands>; fillRule?: z.infer<typeof fillRule> }
  | { type: "image"; style: z.infer<typeof imageStyle>; source: string }
  | { type: "icon"; library: z.infer<typeof iconLibrary>; icon: string; style?: z.infer<typeof iconStyle> }
  | { type: "text"; style: z.infer<typeof textStyle>; content: string; marks?: z.infer<typeof textMark>[] }
  | { type: "instance"; componentRef: string; overrides?: Record<string, Record<string, unknown>>; slots?: Record<string, WireNode[]>; variant?: Record<string, string> }
  | { type: "note"; content: string; exportable?: true }
  | ({ type: "frame"; style: z.infer<typeof boxStyle>; clipContent?: boolean; slot?: true; children: WireNode[] } & WireFrameLayout)
);
export interface WireComponentDefinition { id: string; name: string; node: WireNode; properties?: z.infer<typeof componentProperty>[]; variants?: z.infer<typeof wireComponentVariant>[] }
export type WireEmbeddedFont = z.infer<typeof wireEmbeddedFont>;
export interface WireDocument { version: 1; children: WireNode[]; palette?: PaletteColor[]; spacing?: SpacingToken[]; components?: WireComponentDefinition[]; themes?: string[]; fonts?: WireEmbeddedFont[]; variables?: Variable[] }

const nodeSchema: z.ZodType<WireNode> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.strictObject({ id: nodeId, name, type: z.literal("rectangle"), ...wireGeometry, isMask: z.literal(true).optional(), style: boxStyle }),
    z.strictObject({ id: nodeId, name, type: z.literal("ellipse"), ...wireGeometry, isMask: z.literal(true).optional(), style: shapeStyle }),
    z.strictObject({ id: nodeId, name, type: z.literal("path"), ...wireGeometry, commands: vectorCommands, fillRule: fillRule.optional(), style: pathStyle }),
    z.strictObject({ id: nodeId, name, type: z.literal("image"), ...wireGeometry, style: imageStyle, source: z.string().max(MAX_IMAGE_SOURCE_LENGTH).regex(IMAGE_SOURCE_PATTERN) }),
    z.strictObject({ id: nodeId, name, type: z.literal("icon"), ...wireGeometry, library: iconLibrary, icon: iconName, style: iconStyle.optional() }),
    z.strictObject({ id: nodeId, name, type: z.literal("frame"), ...wireGeometry, style: boxStyle, clipContent: z.boolean().optional(),
      layoutMode: layoutMode.optional(), padding: wireLayoutPadding.optional(), gap: layoutGap.optional(), paddingRef: id.optional(), gapRef: id.optional(), theme: themeName.optional(), slot: z.literal(true).optional(), alignItems: layoutAlignment.optional(), justifyContent: layoutJustify.optional(),
      children: z.array(nodeSchema) }),
    z.strictObject({ id: nodeId, name, type: z.literal("text"), ...wireGeometry, content: z.string(), style: textStyle, marks: z.array(textMark).optional() }),
    z.strictObject({ id: nodeId, name, type: z.literal("instance"), ...wireGeometry, componentRef: id, overrides: z.record(z.string(), wireInstanceOverride).optional(), slots: z.record(z.string(), z.array(nodeSchema)).optional(), variant: variantValues.optional() }),
    z.strictObject({ id: nodeId, name, type: z.literal("note"), ...wireGeometry, content: z.string(), exportable: z.literal(true).optional() }),
  ]),
);

const componentDefinition = z.strictObject({ id, name, node: nodeSchema, properties: z.array(componentProperty).min(1).optional(), variants: z.array(wireComponentVariant).min(1).optional() });

function checkUniqueIds(
  document: { children: (WireNode | DocumentNode)[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
  const seen = new Set<string>();
  function visit(nodes: (WireNode | DocumentNode)[], path: (string | number)[]) {
    nodes.forEach((node, index) => {
      const nodePath = [...path, index];
      if (seen.has(node.id)) context.addIssue({ code: "custom", path: [...nodePath, "id"], message: `ID が重複しています: ${node.id}` });
      seen.add(node.id);
      if (node.type === "text" && node.marks) {
        const issue = textMarkIssue(node.content, node.marks);
        if (issue) context.addIssue({ code: "custom", path: [...nodePath, "marks"], message: issue });
      }
      for (const group of childGroups(node)) visit(group.nodes, [...nodePath, ...group.path]);
    });
  }
  visit(document.children, ["children"]);
}

// slot はコンポーネントの定義の中のフレームだけに付けられる。インスタンスの slot のキーは、定義の slot のフレームを指さなければならない。
function checkSlots(
  document: { children: (WireNode | DocumentNode)[]; components?: { id: string; node: WireNode | DocumentNode }[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
  const components = new Map((document.components ?? []).map((component) => [component.id, component.node]));
  const definitionOf = (ref: string) => components.get(ref);
  function visit(nodes: (WireNode | DocumentNode)[], path: (string | number)[], inDefinition: boolean) {
    nodes.forEach((node, index) => {
      const nodePath = [...path, index];
      if (node.type === "frame" && node.slot && !inDefinition) context.addIssue({ code: "custom", path: [...nodePath, "slot"], message: "slot はコンポーネントの定義の中のフレームにだけ付けられます" });
      if (node.type === "frame") visit(node.children, [...nodePath, "children"], inDefinition);
      if (node.type !== "instance") return;
      const definition = components.get(node.componentRef);
      for (const [key, content] of Object.entries(node.slots ?? {})) {
        const target = definition ? overrideTarget(definition, key, definitionOf) : undefined;
        if (definition && !(target?.type === "frame" && target.slot)) context.addIssue({ code: "custom", path: [...nodePath, "slots", key], message: `slot が見つかりません: ${key}` });
        // 差し替えた中身は定義の外のものなので、その中に slot は置けない。
        visit(content, [...nodePath, "slots", key], false);
      }
    });
  }
  visit(document.children, ["children"], false);
  (document.components ?? []).forEach((component, index) => visit([component.node], ["components", index, "node"], true));
}

type Issues = { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void };
type VariantLike = { values: Record<string, string>; overrides?: Record<string, Record<string, unknown>> };
type ComponentLike = { id: string; node: WireNode | DocumentNode; properties?: { name: string; values: string[] }[]; variants?: VariantLike[] };

// オーバーライド（インスタンスの上書きと組み合わせの差分）のキーは、定義のツリー（入れ子のインスタンスはその定義）の中の要素を指さなければならない。
function checkOverrideKeys(document: { children: (WireNode | DocumentNode)[]; components?: ComponentLike[] }, context: Issues) {
  const components = new Map((document.components ?? []).map((component) => [component.id, component.node]));
  const definitionOf = (ref: string) => components.get(ref);
  // インスタンスの上書きは定義のルートを指せない（ルートはインスタンス自身の属性で決める）。組み合わせの差分はルートも指せる。
  function checkEntries(definition: WireNode | DocumentNode, overrides: Record<string, Record<string, unknown>>, path: (string | number)[], allowRoot: boolean) {
    for (const [key, override] of Object.entries(overrides)) {
      const target = overrideTarget(definition, key, definitionOf);
      if (!target) { context.addIssue({ code: "custom", path: [...path, key], message: `オーバーライド対象が見つかりません: ${key}` }); continue; }
      if (!allowRoot && pointsToDefinitionRoot(definition, key, definitionOf)) { context.addIssue({ code: "custom", path: [...path, key], message: `定義のルートは上書きできません（インスタンス自身の属性で指定します）: ${key}` }); continue; }
      const excluded = excludedOverrideKeys(target.type, override);
      if (excluded.length > 0) context.addIssue({ code: "custom", path: [...path, key], message: `${target.type} には上書きできない属性です: ${excluded.join(", ")}` });
    }
  }
  function visit(nodes: (WireNode | DocumentNode)[], path: (string | number)[]) {
    nodes.forEach((node, index) => {
      for (const group of childGroups(node)) visit(group.nodes, [...path, index, ...group.path]);
      if (node.type !== "instance") return;
      const definition = components.get(node.componentRef);
      if (definition) checkEntries(definition, node.overrides ?? {}, [...path, index, "overrides"], false);
    });
  }
  visit(document.children, ["children"]);
  (document.components ?? []).forEach((component, index) => {
    visit([component.node], ["components", index, "node"]);
    (component.variants ?? []).forEach((variant, position) => checkEntries(component.node, variant.overrides ?? {}, ["components", index, "variants", position, "overrides"], true));
  });
}

// 属性と組み合わせは一緒に持ち、組み合わせは全属性の宣言済みの値を重複なく指定する。インスタンスは定義にある組み合わせだけを選べる。
function checkVariants(document: { children: (WireNode | DocumentNode)[]; components?: ComponentLike[] }, context: Issues) {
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
      if (combinations.has(combination)) context.addIssue({ code: "custom", path, message: `組み合わせが重複しています: ${variantLabel(variant.values)}` });
      combinations.add(combination);
    });
  });
  function visit(nodes: (WireNode | DocumentNode)[], path: (string | number)[]) {
    nodes.forEach((node, index) => {
      for (const group of childGroups(node)) visit(group.nodes, [...path, index, ...group.path]);
      if (node.type !== "instance" || node.variant === undefined) return;
      const definition = components.get(node.componentRef);
      if (!definition) return;
      if (definition.variants === undefined) context.addIssue({ code: "custom", path: [...path, index, "variant"], message: `組み合わせを持たないコンポーネントです: ${definition.id}` });
      else if (!findVariant(definition.variants, node.variant)) context.addIssue({ code: "custom", path: [...path, index, "variant"], message: `組み合わせが見つかりません: ${variantLabel(node.variant)}` });
    });
  }
  visit(document.children, ["children"]);
  (document.components ?? []).forEach((component, index) => visit([component.node], ["components", index, "node"]));
}

function variantLabel(values: Record<string, string>): string {
  return Object.entries(values).map(([key, value]) => `${key}=${value}`).join(", ");
}

// メモはデザインの要素ではないので、文書の最上位にだけ置ける（フレーム・コンポーネント・slot の中には置けない）。
function checkNotes(
  document: { children: (WireNode | DocumentNode)[]; components?: { node: WireNode | DocumentNode }[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
  function visit(nodes: (WireNode | DocumentNode)[], path: (string | number)[], nested: boolean) {
    nodes.forEach((node, index) => {
      if (node.type === "note" && nested) context.addIssue({ code: "custom", path: [...path, index], message: `メモは文書の最上位にだけ置けます: ${node.name}` });
      if (node.type === "note" && (node.flipX || node.flipY)) context.addIssue({ code: "custom", path: [...path, index], message: `メモは反転できません: ${node.name}` });
      if (node.type === "note" && node.annotation !== undefined) context.addIssue({ code: "custom", path: [...path, index], message: `メモには注記を付けられません: ${node.name}` });
      for (const group of childGroups(node)) visit(group.nodes, [...path, index, ...group.path], true);
    });
  }
  visit(document.children, ["children"], false);
  (document.components ?? []).forEach((component, index) => visit([component.node], ["components", index, "node"], true));
}

// 変数の ID と名前、テーマごとの値のテーマ、フォントの書体を確かめ、要素の参照は種類に合う属性から、ある変数を指すものに限る。
function checkVariables(
  document: { children: (WireNode | DocumentNode)[]; components?: { node: WireNode | DocumentNode }[]; themes?: string[]; fonts?: { family: string }[]; variables?: Variable[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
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
  function visit(nodes: (WireNode | DocumentNode)[], path: (string | number)[]) {
    nodes.forEach((node, index) => {
      const allowed = variableTargetsOf(node.type);
      for (const [target, ref] of Object.entries(node.variableRefs ?? {})) {
        const at = [...path, index, "variableRefs", target];
        const found = variables.find((item) => item.id === ref);
        if (!allowed.includes(target as VariableTarget)) context.addIssue({ code: "custom", path: at, message: `${node.type} は ${target} に変数を参照できません` });
        else if (!found) context.addIssue({ code: "custom", path: at, message: `変数が見つかりません: ${ref}` });
        else if (found.type !== TARGET_VARIABLE_TYPE[target as VariableTarget]) context.addIssue({ code: "custom", path: at, message: `${target} には${TARGET_VARIABLE_TYPE[target as VariableTarget] === "number" ? "数値" : "フォント"}の変数を参照してください: ${found.name}` });
        else if (target === "fontSize" && found.type === "number" && [found.value, ...Object.values(found.themes ?? {})].some((value) => value <= 0)) context.addIssue({ code: "custom", path: at, message: `文字サイズには正の値の変数を参照してください: ${found.name}` });
      }
      for (const group of childGroups(node)) visit(group.nodes, [...path, index, ...group.path]);
    });
  }
  visit(document.children, ["children"]);
  (document.components ?? []).forEach((component, index) => visit([component.node], ["components", index, "node"]));
}

// アイコンの名前は、そのアイコン集にあるものに限る（描けない名前を黙って置かない）。
function checkIcons(
  document: { children: (WireNode | DocumentNode)[]; components?: { node: WireNode | DocumentNode }[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
  function visit(nodes: (WireNode | DocumentNode)[], path: (string | number)[]) {
    nodes.forEach((node, index) => {
      if (node.type === "icon" && !hasIcon(node.library, node.icon)) context.addIssue({ code: "custom", path: [...path, index, "icon"], message: `アイコンが見つかりません: ${node.library}/${node.icon}` });
      for (const group of childGroups(node)) visit(group.nodes, [...path, index, ...group.path]);
    });
  }
  visit(document.children, ["children"]);
  (document.components ?? []).forEach((component, index) => visit([component.node], ["components", index, "node"]));
}

// 埋め込んだフォントの ID とファミリ名・太さの範囲を確かめ、テキストの書体は組み込みか埋め込んだファミリ名に限る。
function checkFonts(
  document: { children: (WireNode | DocumentNode)[]; components?: { node: WireNode | DocumentNode }[]; fonts?: { id: string; family: string; style?: string; weight: number | [number, number] }[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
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
  function visit(nodes: (WireNode | DocumentNode)[], path: (string | number)[]) {
    nodes.forEach((node, index) => {
      if (node.type === "text" && node.style.fontFamily !== undefined && !known(node.style.fontFamily)) {
        context.addIssue({ code: "custom", path: [...path, index, "style", "fontFamily"], message: `書体が見つかりません: ${node.style.fontFamily}` });
      }
      for (const group of childGroups(node)) visit(group.nodes, [...path, index, ...group.path]);
    });
  }
  visit(document.children, ["children"]);
  // 上書きと組み合わせの差分の書体は、重ねた結果の検証（overrideValueIssues）で確かめる。
  (document.components ?? []).forEach((component, index) => visit([component.node], ["components", index, "node"]));
}

// テーマ名は重複させない。パレット色のテーマごとの値は最初以外のテーマだけに持たせ、フレームのテーマは宣言済みの名前に限る。
function checkThemes(
  document: { children: (WireNode | DocumentNode)[]; palette?: PaletteColor[]; components?: { node: WireNode | DocumentNode }[]; themes?: string[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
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
  function visit(nodes: (WireNode | DocumentNode)[], path: (string | number)[]) {
    nodes.forEach((node, index) => {
      if (node.type === "frame" && node.theme !== undefined && !seen.has(node.theme)) context.addIssue({ code: "custom", path: [...path, index, "theme"], message: `テーマが見つかりません: ${node.theme}` });
      for (const group of childGroups(node)) visit(group.nodes, [...path, index, ...group.path]);
    });
  }
  visit(document.children, ["children"]);
  (document.components ?? []).forEach((component, index) => visit([component.node], ["components", index, "node"]));
}

function checkUniquePaletteIds(
  document: { palette?: PaletteColor[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
  const seen = new Set<string>();
  (document.palette ?? []).forEach((color, index) => {
    if (seen.has(color.id)) context.addIssue({ code: "custom", path: ["palette", index, "id"], message: `ID が重複しています: ${color.id}` });
    seen.add(color.id);
  });
}

function checkSpacingReferences(
  document: { children: (WireNode | DocumentNode)[]; spacing?: SpacingToken[]; components?: { node: WireNode | DocumentNode }[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
  const ids = new Set<string>();
  (document.spacing ?? []).forEach((token, index) => {
    if (ids.has(token.id)) context.addIssue({ code: "custom", path: ["spacing", index, "id"], message: `ID が重複しています: ${token.id}` });
    ids.add(token.id);
  });
  function visit(nodes: (WireNode | DocumentNode)[], path: (string | number)[]) {
    nodes.forEach((node, index) => {
      if (node.type === "frame") {
        for (const key of ["paddingRef", "gapRef"] as const) {
          if (node[key] !== undefined && !ids.has(node[key])) context.addIssue({ code: "custom", path: [...path, index, key], message: `余白値が見つかりません: ${node[key]}` });
        }
      }
      for (const group of childGroups(node)) visit(group.nodes, [...path, index, ...group.path]);
    });
  }
  visit(document.children, ["children"]);
  (document.components ?? []).forEach((component, index) => visit([component.node], ["components", index, "node"]));
}

function checkUniqueComponentIds(
  document: { components?: { id: string; node: WireNode | DocumentNode }[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
  const seen = new Set<string>();
  function visitNodes(nodes: (WireNode | DocumentNode)[], path: (string | number)[]) {
    nodes.forEach((node, index) => {
      const nodePath = [...path, index];
      if (seen.has(node.id)) context.addIssue({ code: "custom", path: [...nodePath, "id"], message: `ID が重複しています: ${node.id}` });
      seen.add(node.id);
      if (node.type === "text" && node.marks) {
        const issue = textMarkIssue(node.content, node.marks);
        if (issue) context.addIssue({ code: "custom", path: [...nodePath, "marks"], message: issue });
      }
      for (const group of childGroups(node)) visitNodes(group.nodes, [...nodePath, ...group.path]);
    });
  }
  (document.components ?? []).forEach((component, index) => {
    if (seen.has(component.id)) context.addIssue({ code: "custom", path: ["components", index, "id"], message: `ID が重複しています: ${component.id}` });
    seen.add(component.id);
    visitNodes([component.node], ["components", index, "node"]);
  });
}

function collectInstanceRefs(node: WireNode | DocumentNode, refs: Set<string>) {
  if (node.type === "instance") refs.add(node.componentRef);
  childNodes(node).forEach((child) => collectInstanceRefs(child, refs));
}

function checkComponentReferences(
  document: { children: (WireNode | DocumentNode)[]; components?: { id: string; node: WireNode | DocumentNode }[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
  const components = document.components ?? [];
  const componentIds = new Set(components.map((component) => component.id));
  function checkDangling(nodes: (WireNode | DocumentNode)[], path: (string | number)[]) {
    nodes.forEach((node, index) => {
      const nodePath = [...path, index];
      if (node.type === "instance" && !componentIds.has(node.componentRef)) {
        context.addIssue({ code: "custom", path: [...nodePath, "componentRef"], message: `コンポーネント定義が見つかりません: ${node.componentRef}` });
      }
      for (const group of childGroups(node)) checkDangling(group.nodes, [...nodePath, ...group.path]);
    });
  }
  checkDangling(document.children, ["children"]);
  components.forEach((component, index) => checkDangling([component.node], ["components", index, "node"]));

  const graph = new Map<string, Set<string>>();
  for (const component of components) graph.set(component.id, new Set());
  for (const component of components) {
    const refs = new Set<string>();
    collectInstanceRefs(component.node, refs);
    for (const ref of refs) if (graph.has(ref)) graph.get(component.id)!.add(ref);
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

function checkPaletteReferences(
  document: { children: (WireNode | DocumentNode)[]; palette?: PaletteColor[]; components?: { node: WireNode | DocumentNode; variants?: { overrides?: Record<string, unknown> }[] }[] },
  context: { addIssue(issue: { code: "custom"; path: (string | number)[]; message: string }): void },
) {
  const ids = new Set((document.palette ?? []).map((item) => item.id));
  const visitColor = (value: unknown, path: (string | number)[]) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const ref = value as { type?: unknown; id?: unknown };
    if (ref.type !== "palette" || typeof ref.id !== "string" || ids.has(ref.id)) return;
    context.addIssue({ code: "custom", path: ["palette", ...path], message: `参照先のパレット色が見つかりません: ${ref.id}` });
  };
  const visitFill = (value: unknown, path: (string | number)[]) => {
    if (value === null || typeof value === "string") return;
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const fill = value as { type?: unknown; stops?: unknown };
    if (fill.type === "palette") { visitColor(value, path); return; }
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
    if ("stroke" in style && style.stroke && typeof style.stroke === "object") visitColor((style.stroke as { color?: unknown }).color, [...path, "stroke", "color"]);
    if ("border" in style && style.border && typeof style.border === "object") {
      for (const side of ["top", "right", "bottom", "left"] as const) {
        const edge = (style.border as Record<string, unknown>)[side];
        if (edge && typeof edge === "object") visitColor((edge as { color?: unknown }).color, [...path, "border", side, "color"]);
      }
    }
    if ("color" in style) visitColor(style.color, [...path, "color"]);
  };
  const visitNode = (value: unknown, path: (string | number)[]) => {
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
    if (node.type === "instance" && node.overrides && typeof node.overrides === "object") {
      for (const [key, override] of Object.entries(node.overrides as Record<string, unknown>)) {
        visitNode(override, [...path, "overrides", key]);
      }
    }
    if (node.type === "frame" && Array.isArray(node.children)) {
      node.children.forEach((child, index) => visitNode(child, [...path, "children", index]));
    }
    if (node.type === "instance" && node.slots && typeof node.slots === "object") {
      for (const [key, nodes] of Object.entries(node.slots as Record<string, unknown>)) {
        if (Array.isArray(nodes)) nodes.forEach((child, index) => visitNode(child, [...path, "slots", key, index]));
      }
    }
  };
  document.children.forEach((node, index) => visitNode(node, ["children", index]));
  (document.components ?? []).forEach((component, index) => {
    visitNode(component.node, ["components", index, "node"]);
    (component.variants ?? []).forEach((variant, position) => {
      for (const [key, override] of Object.entries(variant.overrides ?? {})) visitNode(override, ["components", index, "variants", position, "overrides", key]);
    });
  });
}

export const documentSchema = z.strictObject({ version: z.literal(1), children: z.array(nodeSchema), palette: z.array(paletteColor).optional(), spacing: z.array(spacingToken).optional(), components: z.array(componentDefinition).optional(), themes: z.array(themeName).optional(), fonts: z.array(wireEmbeddedFont).optional(), variables: z.array(variable).optional() }).superRefine(checkThemes).superRefine(checkVariables).superRefine(checkFonts).superRefine(checkIcons).superRefine(checkNotes).superRefine(checkOverrideKeys).superRefine(checkVariants).superRefine(checkSlots).superRefine(checkUniqueIds).superRefine(checkUniquePaletteIds).superRefine(checkUniqueComponentIds).superRefine(checkComponentReferences).superRefine(checkPaletteReferences).superRefine(checkSpacingReferences);

const internalGeometry = { variableRefs: variableRefs.optional(), x: coordinate, y: coordinate, width: dimension, height: dimension, rotation: coordinate, flipX: flip, flipY: flip, annotation: annotation.optional(), visible: z.boolean(), layoutPositioning: z.literal("absolute").optional(), opacity, shadows: z.array(normalizedShadow), blur, widthConstraint: sizeConstraint, heightConstraint: sizeConstraint, animations: z.array(normalizedAnimation) };
const internalNodeVariants = () => [
  z.strictObject({ id: nodeId, name, type: z.literal("rectangle"), ...internalGeometry, isMask: z.boolean(), style: normalizedBoxStyle }),
  z.strictObject({ id: nodeId, name, type: z.literal("ellipse"), ...internalGeometry, isMask: z.boolean(), style: normalizedShapeStyle }),
  z.strictObject({ id: nodeId, name, type: z.literal("path"), ...internalGeometry, commands: vectorCommands, fillRule, style: normalizedPathStyle }),
  z.strictObject({ id: nodeId, name, type: z.literal("image"), ...internalGeometry, style: normalizedImageStyle, source: z.string().max(MAX_IMAGE_SOURCE_LENGTH).regex(IMAGE_SOURCE_PATTERN) }),
  z.strictObject({ id: nodeId, name, type: z.literal("icon"), ...internalGeometry, library: iconLibrary, icon: iconName, style: normalizedIconStyle }),
  z.strictObject({ id: nodeId, name, type: z.literal("frame"), ...internalGeometry, style: normalizedBoxStyle, clipContent: z.boolean(), layoutMode, padding: layoutPadding, gap: layoutGap, paddingRef: id.optional(), gapRef: id.optional(), theme: themeName.optional(), slot: z.literal(true).optional(), alignItems: layoutAlignment, justifyContent: layoutJustify, children: z.array(internalNodeSchema) }),
  z.strictObject({ id: nodeId, name, type: z.literal("text"), ...internalGeometry, content: z.string(), style: normalizedTextStyle, marks: z.array(textMark).optional() }),
  z.strictObject({ id: nodeId, name, type: z.literal("instance"), ...internalGeometry, componentRef: id, overrides: z.record(z.string(), instanceOverride), slots: z.record(z.string(), z.array(internalNodeSchema)).optional(), variant: variantValues.optional() }),
  z.strictObject({ id: nodeId, name, type: z.literal("note"), ...internalGeometry, content: z.string(), exportable: z.boolean() }),
] as const;
const internalNodeSchema: z.ZodType<DocumentNode> = z.lazy(() => z.discriminatedUnion("type", internalNodeVariants()));

/** 要素の種類ごとの、内部モデルの属性の名前。上書きできる属性を決め忘れていないかの検査に使う。 */
export function internalNodeAttributes(): Record<DocumentNode["type"], string[]> {
  return Object.fromEntries(internalNodeVariants().map((variant) => [variant.shape.type.value, Object.keys(variant.shape)])) as Record<DocumentNode["type"], string[]>;
}

const internalComponentDefinition = z.strictObject({ id, name, node: internalNodeSchema, properties: z.array(componentProperty).min(1).optional(), variants: z.array(componentVariant).min(1).optional() });

const internalDocumentBase = z.strictObject({ version: z.literal(1), children: z.array(internalNodeSchema), palette: z.array(paletteColor), spacing: z.array(spacingToken), components: z.array(internalComponentDefinition), themes: z.array(themeName).optional(), fonts: z.array(embeddedFont).optional(), variables: z.array(variable).optional() });
export const internalDocumentSchema = internalDocumentBase.superRefine(checkThemes).superRefine(checkVariables).superRefine(checkFonts).superRefine(checkIcons).superRefine(checkNotes).superRefine(checkOverrideKeys).superRefine(checkVariants).superRefine(checkSlots).superRefine(checkUniqueIds).superRefine(checkUniquePaletteIds).superRefine(checkUniqueComponentIds).superRefine(checkComponentReferences).superRefine(checkPaletteReferences).superRefine(checkSpacingReferences).superRefine(checkOverrideValues);

function normalizeAnimation(input: z.infer<typeof animation>): Animation {
  return {
    ...input,
    delay: input.delay ?? DEFAULT_ANIMATION_DELAY,
    repeat: input.repeat ?? DEFAULT_ANIMATION_REPEAT,
    tracks: input.tracks.map((track) => ({
      ...track,
      keyframes: track.keyframes.map((keyframe) => ({ ...keyframe, easing: keyframe.easing ?? DEFAULT_EASING })),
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
      },
    };
    case "icon": return {
      ...node, ...common,
      style: { color: node.style?.color ?? DEFAULT_ICON_STYLE.color, strokeWidth: node.style?.strokeWidth ?? DEFAULT_ICON_STYLE.strokeWidth },
    };
    case "ellipse": return {
      ...node, ...common, isMask: node.isMask ?? false,
      style: { ...node.style, stroke: node.style.stroke ?? null },
    };
    case "path": return {
      ...node, ...common, fillRule: node.fillRule ?? "nonzero",
      style: { ...node.style, stroke: canonicalStroke(node.style.stroke ?? null) },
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
    ...style, stroke: style.stroke ?? null,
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
    ...(node.variableRefs && Object.keys(node.variableRefs).length > 0 ? { variableRefs: node.variableRefs } : {}),
    ...(rotation === 0 ? {} : { rotation }),
    ...(node.flipX ? { flipX: true as const } : {}),
    ...(node.flipY ? { flipY: true as const } : {}),
    ...(node.annotation !== undefined ? { annotation: node.annotation } : {}),
    ...(node.visible ? {} : { visible: false }),
    ...(node.layoutPositioning === "absolute" ? { layoutPositioning: "absolute" as const } : {}),
    ...(node.opacity === 1 ? {} : { opacity: node.opacity }),
    ...(node.shadows.length === 0 ? {} : { shadows: node.shadows.map(({ kind, spread, ...rest }) => ({ ...(kind === "inner" ? { kind } : {}), ...rest, ...(spread === 0 ? {} : { spread }) })) }),
    ...(node.blur === 0 ? {} : { blur: node.blur }),
    ...compactSize("widthConstraint", node.widthConstraint),
    ...compactSize("heightConstraint", node.heightConstraint),
    ...(node.animations.length === 0 ? {} : { animations: node.animations.map(compactAnimation) }),
  };
}

function compactPathStyle(style: z.infer<typeof normalizedPathStyle>): z.infer<typeof pathStyle> {
  return { fill: style.fill, ...(style.stroke === null ? {} : { stroke: canonicalStroke(style.stroke) }) };
}

const isPadding = (value: unknown): value is Padding =>
  typeof value === "object" && value !== null && ["top", "right", "bottom", "left"].every((side) => typeof (value as Record<string, unknown>)[side] === "number");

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
  return { fill: style.fill, ...(style.stroke === null ? {} : { stroke: style.stroke }) };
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
  const { fontFamily, fontWeight, lineHeight, letterSpacing, ...required } = style;
  return { ...required,
      ...(fontFamily === DEFAULT_TEXT_STYLE.fontFamily ? {} : { fontFamily }),
      ...(fontWeight === DEFAULT_TEXT_STYLE.fontWeight ? {} : { fontWeight }),
      ...(lineHeight === DEFAULT_TEXT_STYLE.lineHeight ? {} : { lineHeight }),
      ...(letterSpacing === DEFAULT_TEXT_STYLE.letterSpacing ? {} : { letterSpacing }),
  };
}

function compactNode(node: DocumentNode): WireNode {
  const common = compactCommonFields(node);
  switch (node.type) {
    case "image": return { ...common, type: "image", source: node.source, style: compactImageStyle(node.style) };
    case "text": return {
      ...common, type: "text", content: node.content, style: compactTextStyle(node.style),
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
      ...common, type: "path", commands: node.commands, style: compactPathStyle(node.style),
      ...(node.fillRule === "nonzero" ? {} : { fillRule: node.fillRule }),
    };
    case "ellipse": return {
      ...common, type: "ellipse", style: compactShapeStyle(node.style), ...(node.isMask ? { isMask: true } : {}),
    };
    case "rectangle": return {
      ...common, type: "rectangle", style: compactBoxStyle(node.style), ...(node.isMask ? { isMask: true } : {}),
    };
    case "frame": return {
      ...common, type: "frame", style: compactBoxStyle(node.style),
      ...(node.clipContent ? {} : { clipContent: false }),
      ...(node.layoutMode === DEFAULT_LAYOUT_MODE ? {} : { layoutMode: node.layoutMode }),
      ...(compactPadding(node.padding) === 0 ? {} : { padding: compactPadding(node.padding) }),
      ...(node.gap === DEFAULT_LAYOUT_GAP ? {} : { gap: node.gap }),
      ...(node.paddingRef === undefined ? {} : { paddingRef: node.paddingRef }),
      ...(node.gapRef === undefined ? {} : { gapRef: node.gapRef }),
      ...(node.theme === undefined ? {} : { theme: node.theme }),
      ...(node.slot ? { slot: true as const } : {}),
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

type IssuePath = (string | number)[];

/**
 * 上書きを定義の要素へ重ねた結果が、要素として正しいかを確かめる。範囲・組み合わせの規則と、
 * 文書の中の参照（テーマ・変数・共通余白・パレット色・書体・アイコン）は要素と同じ検証に通す。`path` は重ねた要素の中の位置。
 */
export function overrideValueIssues(document: Document, target: DocumentNode, override: InstanceOverride): OverrideIssue[] {
  if (typeof override !== "object" || override === null || Array.isArray(override)) return [{ path: [], message: "上書きはオブジェクトで指定してください" }];
  const excluded = excludedOverrideKeys(target.type, override);
  if (excluded.length > 0) return [{ path: [], message: `${target.type} には上書きできない属性です: ${excluded.join(", ")}` }];
  const applied = applyOverride(target, override);
  // 子の並びと入れ子の上書きは上書きの対象外なので、重ねた要素だけを確かめる。
  const node = (applied.type === "frame" ? { ...applied, children: [] }
    : applied.type === "instance" ? (({ slots: _slots, ...rest }) => ({ ...rest, overrides: {} }))(applied) : applied) as DocumentNode;
  const parsed = internalNodeSchema.safeParse(node);
  if (!parsed.success) return parsed.error.issues.map((issue) => ({ path: issue.path.filter((key): key is string | number => typeof key !== "symbol"), message: issue.message }));
  const issues: OverrideIssue[] = [];
  const context = { addIssue(issue: { path: IssuePath; message: string }) {
    // 文書全体の項目（パレット・変数の一覧など）の問題は文書そのものの検証で扱うので、要素の中の問題だけを集める。
    const at = issue.path[0] === "palette" ? issue.path.slice(1) : issue.path;
    if (at[0] === "children" && at[1] === 0) issues.push({ path: at.slice(2), message: issue.message });
  } };
  const probe = { children: [node], palette: document.palette, spacing: document.spacing, components: [], themes: document.themes, fonts: document.fonts, variables: document.variables };
  for (const check of [checkThemes, checkVariables, checkFonts, checkIcons, checkPaletteReferences, checkSpacingReferences]) check(probe, context as Issues);
  if (node.type === "text" && node.marks) {
    const issue = textMarkIssue(node.content, node.marks);
    if (issue) issues.push({ path: ["marks"], message: issue });
  }
  // 入れ子のインスタンスの組み合わせは、その定義にある組み合わせに限る。
  if (node.type === "instance" && node.variant !== undefined) {
    const definition = document.components.find((component) => component.id === node.componentRef);
    if (!definition?.variants) issues.push({ path: ["variant"], message: `組み合わせを持たないコンポーネントです: ${node.componentRef}` });
    else if (!findVariant(definition.variants, node.variant)) issues.push({ path: ["variant"], message: `組み合わせが見つかりません: ${variantLabel(node.variant)}` });
  }
  return issues;
}

/**
 * 文書のすべてのインスタンスの上書きと、コンポーネントの組み合わせの差分について、重ねた結果を確かめる。
 * `path` は文書の中の上書きの位置から始まる。
 */
export function documentOverrideIssues(document: Document): OverrideIssue[] {
  const definitionOf = (ref: string) => document.components.find((component) => component.id === ref)?.node;
  const issues: OverrideIssue[] = [];
  function checkEntries(definition: DocumentNode, overrides: Record<string, InstanceOverride>, path: IssuePath, allowRoot: boolean) {
    for (const [key, override] of Object.entries(overrides)) {
      const target = overrideTarget(definition, key, definitionOf);
      if (!target || (!allowRoot && pointsToDefinitionRoot(definition, key, definitionOf))) continue;
      for (const issue of overrideValueIssues(document, target, override)) issues.push({ path: [...path, key, ...issue.path], message: issue.message });
    }
  }
  function visit(nodes: DocumentNode[], path: IssuePath) {
    nodes.forEach((node, index) => {
      for (const group of childGroups(node)) visit(group.nodes, [...path, index, ...group.path]);
      if (node.type !== "instance") return;
      const definition = definitionOf(node.componentRef);
      if (definition) checkEntries(definition, node.overrides, [...path, index, "overrides"], false);
    });
  }
  visit(document.children, ["children"]);
  document.components.forEach((component, index) => {
    visit([component.node], ["components", index, "node"]);
    (component.variants ?? []).forEach((variant, position) => checkEntries(component.node, variant.overrides, ["components", index, "variants", position, "overrides"], true));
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
  const document: Document = {
    version: 1 as const,
    children: validated.value.children.map(normalizeNode),
    palette: validated.value.palette ?? [],
    spacing: validated.value.spacing ?? [],
    components: (validated.value.components ?? []).map(normalizeComponent),
    ...(validated.value.themes?.length ? { themes: validated.value.themes } : {}),
    ...(validated.value.fonts?.length ? { fonts: validated.value.fonts.map((font): EmbeddedFont => ({
      id: font.id, family: font.family, style: font.style ?? "normal",
      weight: typeof font.weight === "number" ? [font.weight, font.weight] : [font.weight[0], font.weight[1]], source: font.source })) } : {}),
    ...(validated.value.variables?.length ? { variables: validated.value.variables } : {}),
  };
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
    ...(parsed.value.themes?.length ? { themes: parsed.value.themes } : {}),
    ...(parsed.value.fonts?.length ? { fonts: parsed.value.fonts.map((font) => ({
      id: font.id, family: font.family, ...(font.style === "normal" ? {} : { style: font.style }),
      weight: font.weight[0] === font.weight[1] ? font.weight[0] : font.weight, source: font.source })) } : {}),
    ...(parsed.value.variables?.length ? { variables: parsed.value.variables } : {}),
  });
  if (Result.isFailure(wire)) return wire;
  return Result.succeed(JSON.stringify(wire.value, null, 2));
}
