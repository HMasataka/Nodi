import { z } from "zod";

// MCP サーバーが Node で直接読むので、`@/` ではなく相対パスで import する（.oxlintrc.json でこのファイルだけ逆にしている）。
import { BLEND_MODES, bySide, FONT_FEATURES, HEX_COLOR_PATTERN, ICON_LIBRARIES, IMAGE_FITS, LAYOUT_ALIGNMENTS, LAYOUT_JUSTIFIES, LAYOUT_MODES, MAX_GRAIN_SIZE, MAX_GRID_COLUMNS, MIN_GRAIN_SIZE, MIN_PATTERN_SPACING, PATH_FILL_RULES, PATTERN_KINDS, PINNED_EDGES, REPEAT_ATTRIBUTES, SHADOW_KINDS, SHAPE_OPERATIONS, SIZE_MODES, STROKE_ALIGNS, STROKE_CAPS, STROKE_JOINS, TEXT_ALIGNS, VARIABLE_TARGETS, VERTICAL_ALIGNS, WRITING_MODES } from "../document/types.ts";

const id = z.string().min(1);
const idInput = z.strictObject({ id });
const sharedTextStylePatch = { name: z.string().min(1).optional(), fontFamily: z.string().min(1).optional(), fontWeight: z.number().optional(), fontSize: z.number().optional(), lineHeight: z.number().optional(), letterSpacing: z.number().optional(),
  variableRefs: z.strictObject({ fontSize: id.nullable().optional(), font: id.nullable().optional() }).optional() };
const hexColor = z.string().regex(HEX_COLOR_PATTERN);
const paletteRef = z.strictObject({ type: z.literal("palette"), id });
const color = z.union([hexColor, paletteRef]);
// 置く場所。parentId を省くと最上位で、そのときだけ page を指定できる。
const parent = { parentId: id.optional(), page: id.optional() };
const geometry = { x: z.number(), y: z.number(), width: z.number(), height: z.number() };
const cornerRadii = z.strictObject({ topLeft: z.number(), topRight: z.number(), bottomRight: z.number(), bottomLeft: z.number() });
const borderEdge = z.strictObject({ color, width: z.number() });
const unit = z.number().finite().min(0).max(1);
const gradient = z.strictObject({ type: z.literal("linear"), start: z.strictObject({ x: unit, y: unit }), end: z.strictObject({ x: unit, y: unit }),
  stops: z.array(z.strictObject({ position: unit, color })).min(2) });
const radialGradient = z.strictObject({ type: z.literal("radial"), center: z.strictObject({ x: unit, y: unit }), radius: unit.positive(),
  stops: z.array(z.strictObject({ position: unit, color })).min(2) });
const solidOrGradient = z.union([color, gradient, radialGradient]);
const stroke = z.strictObject({ color: solidOrGradient, width: z.number(), dash: z.array(z.number()).optional(), align: z.enum(STROKE_ALIGNS).optional() });
// 端と角はパスの線だけが持てる。ほかの種類へ渡すとアプリ側でエラーにする。
const shapeStroke = stroke.extend({ cap: z.enum(STROKE_CAPS).optional(), join: z.enum(STROKE_JOINS).optional() });
const conicGradient = z.strictObject({ type: z.literal("conic"), center: z.strictObject({ x: unit, y: unit }), angle: z.number().finite(),
  stops: z.array(z.strictObject({ position: unit, color })).min(2) });
const patternFill = z.strictObject({ type: z.literal("pattern"), pattern: z.enum(PATTERN_KINDS), spacing: z.number().finite().min(MIN_PATTERN_SPACING), size: z.number().finite().positive(),
  angle: z.number().finite(), color, background: color.nullable() });
const border = z.strictObject(bySide(borderEdge.optional()));
const focalPoint = z.strictObject({ x: z.number().finite().min(0).max(1), y: z.number().finite().min(0).max(1) });
// 余白は全辺共通の数値か、4辺の指定。
const padding = z.union([z.number().finite().nonnegative(), z.strictObject(bySide(z.number().finite().nonnegative()))]);
const filters = z.strictObject({ brightness: z.number().finite().nonnegative().optional(), contrast: z.number().finite().nonnegative().optional(),
  saturate: z.number().finite().nonnegative().optional(), grayscale: z.number().finite().min(0).max(1).optional(),
  sepia: z.number().finite().min(0).max(1).optional(), hueRotate: z.number().finite().optional() });
const gridColumn = z.discriminatedUnion("mode", [z.strictObject({ mode: z.literal("fixed"), size: z.number().finite().positive() }),
  z.strictObject({ mode: z.literal("fill"), size: z.number().finite().positive().optional() }), z.strictObject({ mode: z.literal("hug") })]);
const paint = z.union([color, gradient, radialGradient, conicGradient, patternFill]);
// 配列では、前のものほど上に描く。
const fill = z.union([paint, z.array(paint).min(1)]).nullable();
const boxStyle = { fill: fill.optional(), stroke: shapeStroke.nullable().optional(), cornerRadii: cornerRadii.optional() };
const pathCommands = z.array(z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("move"), x: z.number(), y: z.number() }),
  z.strictObject({ kind: z.literal("line"), x: z.number(), y: z.number() }),
  z.strictObject({ kind: z.literal("cubic"), x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number(), x: z.number(), y: z.number() }),
  z.strictObject({ kind: z.literal("close") }),
]));
const pathFillRule = z.enum(PATH_FILL_RULES);
const hasChange = (value: { id: string }) => Object.keys(value).some((key) => key !== "id");
const iconLibrary = z.enum(ICON_LIBRARIES);
const iconStrokeWidth = z.number().finite().positive();

// インスタンスの上書きと、コンポーネントの組み合わせの差分で共用する属性。
// 上書きと組み合わせの差分は、指した要素と同じ形の部分的な差分。形と値はアプリ側で、重ねた結果を要素の検証に通して確かめる。
const overrideDiff = z.record(z.string(), z.unknown()).refine((value) => Object.keys(value).length > 0, "変更する属性を指定してください");
// 一部だけを戻す属性のパス（`.` 区切り。例：style.stroke.color）。
const overridePaths = z.array(z.string().min(1)).min(1).optional();
const variantValues = z.record(z.string(), z.string());
const variantAction = z.strictObject({ type: z.literal("variant"), values: variantValues });
const noAction = z.strictObject({ type: z.literal("none") });

/** 追加する画像の名前・親・位置・大きさ。大きさは省略できる。 */
export const imagePlacement = { name: z.string().min(1).optional(), ...parent, x: z.number(), y: z.number(),
  width: z.number().positive().optional(), height: z.number().positive().optional() };

/** 文書のファイルを扱う操作。読み書きを待つため、ほかの操作と違って非同期に応答する。 @internal */
export const FILE_METHODS = ["save_document", "new_document", "open_document"] as const;
/** 撮影や読み込みを待って、非同期に応答する操作。ほかの操作はすぐに応答する。 */
export const ASYNC_METHODS = ["capture_canvas", "export_frame_png", "add_image", "subset_font", ...FILE_METHODS] as const;

/** まとめて実行に入れられない操作。画面の表示を動かすもの、画面を撮るもの、ファイルを読み書きするもの、入れ子のまとめて実行。 */
export const BATCH_EXCLUDED_METHODS = ["batch", "select_element", "capture_canvas", "export_frame_png", "add_font", "add_image", "subset_font", ...FILE_METHODS] as const;
export const MAX_BATCH_OPERATIONS = 5000;

/**
 * MCP へ返す画像の長辺の上限（px）。Claude が通常の解像度で読む長辺の上限に合わせる。
 * tool_result の画像は自動で縮小されず、大きすぎるとエラーになる（https://platform.claude.com/docs/en/build-with-claude/vision）。
 */
export const MAX_CAPTURE_EDGE = 1568;

export const agentInputs = {
  get_state: z.strictObject({}),
  get_element: idInput,
  select_element: idInput,
  export_frame_png: z.strictObject({ frameId: id }),
  capture_canvas: z.strictObject({ frameId: id.optional(), includeOverlays: z.boolean().optional() }),
  save_document: z.strictObject({ path: z.string().min(1).optional() }),
  new_document: z.strictObject({}),
  open_document: z.strictObject({ path: z.string().min(1) }),
  list_revisions: z.strictObject({}),
  get_revision_element: z.strictObject({ revisionId: id, elementId: id }),
  compare_revisions: z.strictObject({ fromRevisionId: id, toRevisionId: id, elementId: id }),
  check_layout: z.strictObject({ frameId: id, ignoreIds: z.array(id).optional() }),
  measure_elements: z.strictObject({ revisionId: id, firstId: id, secondId: id }),
  add_element: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("rectangle"), name: z.string().optional(), ...parent, ...geometry }),
    z.strictObject({ type: z.literal("ellipse"), name: z.string().optional(), ...parent, ...geometry }),
    z.strictObject({ type: z.literal("frame"), name: z.string().optional(), ...parent, ...geometry }),
    z.strictObject({ type: z.literal("text"), name: z.string().min(1), content: z.string(), ...parent, ...geometry }),
    z.strictObject({ type: z.literal("path"), name: z.string().optional(), ...parent, ...geometry,
      commands: pathCommands, fillRule: pathFillRule.optional() }),
    z.strictObject({ type: z.literal("icon"), name: z.string().optional(), ...parent, ...geometry,
      icon: z.string().min(1), library: iconLibrary.optional(), color: color.optional(), strokeWidth: iconStrokeWidth.optional() }),
    // メモは最上位にだけ置けるので parentId を受け取らない。高さは本文に合わせるので省略できる。
    z.strictObject({ type: z.literal("note"), name: z.string().optional(), content: z.string(), page: id.optional(), x: z.number(), y: z.number(),
      width: z.number().optional(), height: z.number().optional(), exportable: z.boolean().optional() }),
  ]),
  rename_element: z.strictObject({ id, name: z.string() }),
  move_element: z.strictObject({ id, x: z.number(), y: z.number() }),
  reparent_element: z.strictObject({ id, parentId: id.nullable(), page: id.optional(), index: z.number().int().nonnegative().optional(), keep: z.enum(["visual", "local"]).optional() }),
  reorder_element: z.strictObject({ id, direction: z.enum(["front", "back", "forward", "backward"]) }),
  set_text_content: z.strictObject({ id, content: z.string() }),
  set_element_geometry: z.strictObject({ id, ...geometry }),
  set_rotation: z.strictObject({ id, rotation: z.number().finite() }),
  set_skew: z.strictObject({ id, skewX: z.number().gt(-90).lt(90).optional(), skewY: z.number().gt(-90).lt(90).optional() }),
  set_flip: z.strictObject({ id, flipX: z.boolean().optional(), flipY: z.boolean().optional() }),
  set_opacity: z.strictObject({ id, opacity: z.number().finite().min(0).max(1) }),
  set_shadows: z.strictObject({ id, shadows: z.array(z.strictObject({ kind: z.enum(SHADOW_KINDS).optional(), color, offsetX: z.number().finite(), offsetY: z.number().finite(),
    blur: z.number().finite().nonnegative(), spread: z.number().finite().optional() })) }),
  set_blend_mode: z.strictObject({ id, mode: z.enum(["normal", ...BLEND_MODES]) }),
  set_grain: z.strictObject({ id, grain: z.strictObject({ size: z.number().min(MIN_GRAIN_SIZE).max(MAX_GRAIN_SIZE), amount: z.number().positive().max(1) }).nullable() }),
  set_blur: z.strictObject({ id, blur: z.number().finite().nonnegative() }),
  set_backdrop_blur: z.strictObject({ id, blur: z.number().finite().nonnegative() }),
  set_mask: z.strictObject({ id, isMask: z.boolean() }),
  set_visible: z.strictObject({ id, visible: z.boolean() }),
  set_annotation: z.strictObject({ id, annotation: z.string().min(1).nullable() }),
  set_interactions: z.strictObject({ id, hover: z.discriminatedUnion("type", [variantAction, noAction]).nullable().optional(),
    click: z.discriminatedUnion("type", [z.strictObject({ type: z.literal("navigate"), frameId: id }), z.strictObject({ type: z.literal("back") }), variantAction, noAction]).nullable().optional() })
    .refine(hasChange, "変更するきっかけを指定してください"),
  set_pinned_edge: z.strictObject({ id, edge: z.enum(PINNED_EDGES).nullable() }),
  set_layout_positioning: z.strictObject({ id, positioning: z.enum(["auto", "absolute"]) }),
  set_shape_style: z.strictObject({ id, ...boxStyle }).refine(hasChange, "変更するスタイルを指定してください"),
  set_path: z.strictObject({ id, commands: pathCommands.optional(), fillRule: pathFillRule.optional() }).refine(hasChange, "変更するパスを指定してください"),
  set_frame_style: z.strictObject({ id, ...boxStyle, clipContent: z.boolean().optional() }).refine(hasChange, "変更するスタイルを指定してください"),
  set_size_constraint: z.strictObject({ id, axis: z.enum(["width", "height"]), mode: z.enum(SIZE_MODES).optional(),
    min: z.number().finite().positive().nullable().optional(), max: z.number().finite().positive().nullable().optional() })
    .refine((value) => Object.keys(value).some((key) => key !== "id" && key !== "axis"), "変更するサイズモードか最小・最大を指定してください"),
  set_frame_layout: z.strictObject({ id, layoutMode: z.enum(LAYOUT_MODES).optional(), padding: padding.optional(), gap: z.number().finite().nonnegative().optional(),
    paddingRef: id.nullable().optional(), gapRef: id.nullable().optional(), layoutWrap: z.boolean().optional(), rowGap: z.number().finite().nonnegative().nullable().optional(),
    gridColumns: z.array(gridColumn).min(1).max(MAX_GRID_COLUMNS).nullable().optional(), gridRowHeight: z.number().finite().positive().nullable().optional(), alignItems: z.enum(LAYOUT_ALIGNMENTS).optional(),
    justifyContent: z.enum(LAYOUT_JUSTIFIES).optional() }).refine(hasChange, "変更するレイアウトを指定してください"),
  add_spacing_token: z.strictObject({ name: z.string().min(1), value: z.number().finite().nonnegative() }),
  rename_spacing_token: z.strictObject({ id, name: z.string().min(1) }),
  set_spacing_token: z.strictObject({ id, value: z.number().finite().nonnegative() }),
  remove_spacing_token: idInput,
  list_palette: z.strictObject({}),
  add_palette_color: z.strictObject({ name: z.string().min(1), color: hexColor }),
  rename_palette_color: z.strictObject({ id, name: z.string().min(1) }),
  set_palette_color: z.strictObject({ id, color: hexColor }),
  remove_palette_color: idInput,
  duplicate_palette_color: idInput,
  list_fonts: z.strictObject({}),
  add_font: z.strictObject({ source: z.string().min(1) }),
  add_image: z.strictObject({ source: z.string().min(1), ...imagePlacement }),
  remove_font: idInput,
  subset_font: idInput,
  list_variables: z.strictObject({}),
  add_variable: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("number"), name: z.string().min(1).optional(), value: z.number().finite().nonnegative().optional() }),
    z.strictObject({ type: z.literal("font"), name: z.string().min(1).optional(), family: z.string().min(1).optional(), weight: z.number().int().optional() }),
  ]),
  update_variable: z.strictObject({ id, name: z.string().min(1).optional(), value: z.number().finite().nonnegative().optional(),
    themes: z.record(z.string().min(1), z.number().finite().nonnegative().nullable()).optional(), family: z.string().min(1).optional(), weight: z.number().int().optional() })
    .refine(hasChange, "変更する属性を指定してください"),
  remove_variable: idInput,
  bind_variable: z.strictObject({ id, target: z.enum(VARIABLE_TARGETS), variableId: id.nullable() }),
  list_text_styles: z.strictObject({}),
  add_text_style: z.strictObject(sharedTextStylePatch),
  update_text_style: z.strictObject({ id, ...sharedTextStylePatch }).refine(hasChange, "変更する属性を指定してください"),
  remove_text_style: idInput,
  apply_text_style: z.strictObject({ id, textStyleId: id.nullable() }),
  list_pages: z.strictObject({}),
  add_page: z.strictObject({ name: z.string().min(1).optional() }),
  rename_page: z.strictObject({ id, name: z.string().min(1) }),
  move_page: z.strictObject({ id, index: z.number().int().nonnegative() }),
  remove_page: idInput,
  list_themes: z.strictObject({}),
  set_themes: z.strictObject({ themes: z.array(z.string().trim().min(1)) }),
  rename_theme: z.strictObject({ from: z.string().min(1), to: z.string().trim().min(1) }),
  set_palette_theme_color: z.strictObject({ id, theme: z.string().min(1), color: hexColor.nullable() }),
  set_frame_theme: z.strictObject({ id, theme: z.string().min(1).nullable() }),
  search_icons: z.strictObject({ query: z.string(), library: iconLibrary.optional(), limit: z.number().int().min(1).max(200).optional() }),
  set_note: z.strictObject({ id, content: z.string().optional(), exportable: z.boolean().optional() }).refine(hasChange, "変更する属性を指定してください"),
  set_icon: z.strictObject({ id, icon: z.string().min(1).optional(), color: color.optional(), strokeWidth: iconStrokeWidth.optional() }).refine(hasChange, "変更する属性を指定してください"),
  set_border: z.strictObject({ id, border }),
  set_image_style: z.strictObject({ id, fit: z.enum(IMAGE_FITS).optional(), focalPoint: focalPoint.optional(),
    cornerRadii: cornerRadii.optional() }).refine(hasChange, "変更するスタイルを指定してください"),
  set_image_filters: z.strictObject({ id, filters: filters.refine((value) => Object.keys(value).length > 0, "変更するフィルターを指定してください") }),
  set_text_style: z.strictObject({ id, fontSize: z.number().optional(), color: solidOrGradient.optional(), stroke: borderEdge.nullable().optional(),
    textAlign: z.enum(TEXT_ALIGNS).optional(), writingMode: z.enum(WRITING_MODES).optional(), verticalAlign: z.enum(VERTICAL_ALIGNS).optional(), maxLines: z.number().int().positive().nullable().optional(), fontFeatures: z.array(z.enum(FONT_FEATURES)).nullable().optional(), fontFamily: z.string().min(1).optional(),
    fontWeight: z.number().optional(), lineHeight: z.number().optional(), letterSpacing: z.number().optional() }).refine(hasChange, "変更するスタイルを指定してください"),
  set_text_marks: z.strictObject({ id, marks: z.array(z.strictObject({ start: z.number(), end: z.number(), color: color.optional(),
    fontWeight: z.number().optional(), fontSize: z.number().optional(), fontFamily: z.string().min(1).optional(), underline: z.literal(true).optional(), strikethrough: z.literal(true).optional(), ruby: z.string().min(1).optional(), code: z.literal(true).optional() })) }),
  batch: z.strictObject({ operations: z.array(z.strictObject({ method: z.string().min(1), args: z.record(z.string(), z.unknown()).optional() })).min(1).max(MAX_BATCH_OPERATIONS) }),
  combine_shapes: z.strictObject({ ids: z.array(id).min(2), operation: z.enum(SHAPE_OPERATIONS) }),
  delete_element: idInput,
  duplicate_element: idInput,
  list_components: z.strictObject({}),
  create_component: z.strictObject({ sourceId: id, name: z.string().min(1) }),
  rename_component: z.strictObject({ id, name: z.string().min(1) }),
  remove_component: idInput,
  duplicate_component: idInput,
  add_instance: z.strictObject({ componentRef: id, variant: variantValues.optional(), name: z.string().optional(), ...parent, x: z.number(), y: z.number(), width: z.number().finite().positive().optional(), height: z.number().finite().positive().optional() }),
  set_instance_override: z.strictObject({ id, childId: id, override: overrideDiff }),
  reset_instance_override: z.strictObject({ id, childId: id, paths: overridePaths }),
  detach_instance: idInput,
  set_repeat: z.strictObject({ id, repeat: z.strictObject({ componentRef: id,
    fields: z.array(z.strictObject({ name: z.string().min(1), target: id.optional(), attribute: z.enum(REPEAT_ATTRIBUTES) })),
    rows: z.array(z.record(z.string(), z.union([z.string(), z.boolean(), fill, variantValues]))) }).nullable() }),
  expand_repeat: idInput,
  set_component_slot: z.strictObject({ componentId: id, nodeId: id, slot: z.boolean() }),
  add_component_property: z.strictObject({ componentId: id, name: z.string().min(1), values: z.array(z.string().min(1)).min(1) }),
  update_component_property: z.strictObject({ componentId: id, name: z.string().min(1), newName: z.string().min(1).optional(), values: z.array(z.string().min(1)).min(1).optional(), renames: z.record(z.string(), z.string().min(1)).optional() })
    .refine((value) => value.newName !== undefined || value.values !== undefined || value.renames !== undefined, "変更する内容を指定してください"),
  remove_component_property: z.strictObject({ componentId: id, name: z.string().min(1) }),
  add_component_variant: z.strictObject({ componentId: id, values: variantValues }),
  remove_component_variant: z.strictObject({ componentId: id, values: variantValues }),
  set_component_variant_override: z.strictObject({ componentId: id, values: variantValues, childId: id, override: overrideDiff }),
  reset_component_variant_override: z.strictObject({ componentId: id, values: variantValues, childId: id, paths: overridePaths }),
  set_instance_variant: z.strictObject({ id, values: variantValues }),
  fill_slot: z.strictObject({ id, slotId: id, nodeIds: z.array(id) }),
  reset_slot: z.strictObject({ id, slotId: id }),
} as const;

export type AgentMethod = keyof typeof agentInputs;
export type FileMethod = (typeof FILE_METHODS)[number];
export type AsyncMethod = (typeof ASYNC_METHODS)[number];
export type SyncMethod = Exclude<AgentMethod, AsyncMethod>;
