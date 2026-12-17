import { z } from "zod";

const id = z.string().min(1);
const idInput = z.strictObject({ id });
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/);
const paletteRef = z.strictObject({ type: z.literal("palette"), id });
const color = z.union([hexColor, paletteRef]);
const geometry = { x: z.number(), y: z.number(), width: z.number(), height: z.number() };
const cornerRadii = z.strictObject({ topLeft: z.number(), topRight: z.number(), bottomRight: z.number(), bottomLeft: z.number() });
const borderEdge = z.strictObject({ color, width: z.number() });
const stroke = z.strictObject({ color, width: z.number(), dash: z.array(z.number()).optional() });
// 端と角はパスの線だけが持てる。ほかの種類へ渡すとアプリ側でエラーにする。
const shapeStroke = stroke.extend({ cap: z.enum(["butt", "round", "square"]).optional(), join: z.enum(["miter", "round", "bevel"]).optional() });
const unit = z.number().finite().min(0).max(1);
const gradient = z.strictObject({ type: z.literal("linear"), start: z.strictObject({ x: unit, y: unit }), end: z.strictObject({ x: unit, y: unit }),
  stops: z.array(z.strictObject({ position: unit, color })).min(2) });
const radialGradient = z.strictObject({ type: z.literal("radial"), center: z.strictObject({ x: unit, y: unit }), radius: unit.positive(),
  stops: z.array(z.strictObject({ position: unit, color })).min(2) });
const border = z.strictObject({ top: borderEdge.optional(), right: borderEdge.optional(), bottom: borderEdge.optional(), left: borderEdge.optional() });
const focalPoint = z.strictObject({ x: z.number().finite().min(0).max(1), y: z.number().finite().min(0).max(1) });
// 余白は全辺共通の数値か、4辺の指定。
const padding = z.union([z.number().finite().nonnegative(), z.strictObject({ top: z.number().finite().nonnegative(), right: z.number().finite().nonnegative(), bottom: z.number().finite().nonnegative(), left: z.number().finite().nonnegative() })]);
const filters = z.strictObject({ brightness: z.number().finite().nonnegative().optional(), contrast: z.number().finite().nonnegative().optional(),
  saturate: z.number().finite().nonnegative().optional(), grayscale: z.number().finite().min(0).max(1).optional(),
  sepia: z.number().finite().min(0).max(1).optional(), hueRotate: z.number().finite().optional() });
const boxStyle = { fill: z.union([color, gradient, radialGradient]).nullable().optional(), stroke: shapeStroke.nullable().optional(), cornerRadii: cornerRadii.optional() };
const pathCommands = z.array(z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("move"), x: z.number(), y: z.number() }),
  z.strictObject({ kind: z.literal("line"), x: z.number(), y: z.number() }),
  z.strictObject({ kind: z.literal("cubic"), x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number(), x: z.number(), y: z.number() }),
  z.strictObject({ kind: z.literal("close") }),
]));
const pathFillRule = z.enum(["nonzero", "evenodd"]);
const hasChange = (value: { id: string }) => Object.keys(value).some((key) => key !== "id");
const iconLibrary = z.enum(["lucide"]);
const iconStrokeWidth = z.number().finite().positive();

// インスタンスの上書きと、コンポーネントの組み合わせの差分で共用する属性。
const overrideAttributes = { content: z.string().optional(),
    fill: z.union([z.string(), gradient, radialGradient]).nullable().optional(), stroke: shapeStroke.nullable().optional(), color: z.string().optional(),
    source: z.string().optional(), width: z.number().finite().positive().optional(), height: z.number().finite().positive().optional(), visible: z.boolean().optional(),
    opacity: z.number().finite().min(0).max(1).optional(), cornerRadii: cornerRadii.optional(),
    layoutMode: z.enum(["none", "horizontal", "vertical"]).optional(), padding: padding.optional(), gap: z.number().finite().nonnegative().optional(),
    alignItems: z.enum(["start", "center", "end"]).optional(), justifyContent: z.enum(["start", "center", "end", "space-between"]).optional(),
    fontSize: z.number().finite().positive().optional(), fontWeight: z.number().optional(), fontFamily: z.string().min(1).optional(),
    lineHeight: z.number().finite().positive().optional(), letterSpacing: z.number().finite().optional(), textAlign: z.enum(["left", "center", "right"]).optional(),
    icon: z.string().min(1).optional() };
const overrideKeys = z.array(z.enum(["content", "fill", "stroke", "color", "source", "width", "height", "visible", "opacity", "cornerRadii",
    "layoutMode", "padding", "gap", "alignItems", "justifyContent", "fontSize", "fontWeight", "fontFamily", "lineHeight", "letterSpacing", "textAlign", "icon"])).min(1).optional();
const variantValues = z.record(z.string(), z.string());

export const agentInputs = {
  get_state: z.strictObject({}),
  get_element: idInput,
  select_element: idInput,
  list_revisions: z.strictObject({}),
  get_revision_element: z.strictObject({ revisionId: id, elementId: id }),
  compare_revisions: z.strictObject({ fromRevisionId: id, toRevisionId: id, elementId: id }),
  measure_elements: z.strictObject({ revisionId: id, firstId: id, secondId: id }),
  add_element: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("rectangle"), name: z.string().optional(), parentId: id.optional(), ...geometry }),
    z.strictObject({ type: z.literal("ellipse"), name: z.string().optional(), parentId: id.optional(), ...geometry }),
    z.strictObject({ type: z.literal("frame"), name: z.string().optional(), parentId: id.optional(), ...geometry }),
    z.strictObject({ type: z.literal("text"), name: z.string().min(1), content: z.string(), parentId: id.optional(), ...geometry }),
    z.strictObject({ type: z.literal("path"), name: z.string().optional(), parentId: id.optional(), ...geometry,
      commands: pathCommands, fillRule: pathFillRule.optional() }),
    z.strictObject({ type: z.literal("icon"), name: z.string().optional(), parentId: id.optional(), ...geometry,
      icon: z.string().min(1), library: iconLibrary.optional(), color: color.optional(), strokeWidth: iconStrokeWidth.optional() }),
    // メモは最上位にだけ置けるので parentId を受け取らない。高さは本文に合わせるので省略できる。
    z.strictObject({ type: z.literal("note"), name: z.string().optional(), content: z.string(), x: z.number(), y: z.number(),
      width: z.number().optional(), height: z.number().optional(), exportable: z.boolean().optional() }),
  ]),
  rename_element: z.strictObject({ id, name: z.string() }),
  move_element: z.strictObject({ id, x: z.number(), y: z.number() }),
  reparent_element: z.strictObject({ id, parentId: id.nullable(), index: z.number().int().nonnegative().optional(), keep: z.enum(["visual", "local"]).optional() }),
  reorder_element: z.strictObject({ id, direction: z.enum(["front", "back", "forward", "backward"]) }),
  set_text_content: z.strictObject({ id, content: z.string() }),
  set_element_geometry: z.strictObject({ id, ...geometry }),
  set_rotation: z.strictObject({ id, rotation: z.number().finite() }),
  set_flip: z.strictObject({ id, flipX: z.boolean().optional(), flipY: z.boolean().optional() }),
  set_opacity: z.strictObject({ id, opacity: z.number().finite().min(0).max(1) }),
  set_shadows: z.strictObject({ id, shadows: z.array(z.strictObject({ kind: z.enum(["outer", "inner"]).optional(), color, offsetX: z.number().finite(), offsetY: z.number().finite(),
    blur: z.number().finite().nonnegative(), spread: z.number().finite().optional() })) }),
  set_blur: z.strictObject({ id, blur: z.number().finite().nonnegative() }),
  set_mask: z.strictObject({ id, isMask: z.boolean() }),
  set_visible: z.strictObject({ id, visible: z.boolean() }),
  set_layout_positioning: z.strictObject({ id, positioning: z.enum(["auto", "absolute"]) }),
  set_shape_style: z.strictObject({ id, ...boxStyle }).refine(hasChange, "変更するスタイルを指定してください"),
  set_path: z.strictObject({ id, commands: pathCommands.optional(), fillRule: pathFillRule.optional() }).refine(hasChange, "変更するパスを指定してください"),
  set_frame_style: z.strictObject({ id, ...boxStyle, clipContent: z.boolean().optional() }).refine(hasChange, "変更するスタイルを指定してください"),
  set_size_constraint: z.strictObject({ id, axis: z.enum(["width", "height"]), mode: z.enum(["fixed", "fill", "hug"]).optional(),
    min: z.number().finite().positive().nullable().optional(), max: z.number().finite().positive().nullable().optional() })
    .refine((value) => Object.keys(value).some((key) => key !== "id" && key !== "axis"), "変更するサイズモードか最小・最大を指定してください"),
  set_frame_layout: z.strictObject({ id, layoutMode: z.enum(["none", "horizontal", "vertical"]).optional(), padding: padding.optional(), gap: z.number().finite().nonnegative().optional(),
    paddingRef: id.nullable().optional(), gapRef: id.nullable().optional(), alignItems: z.enum(["start", "center", "end"]).optional(),
    justifyContent: z.enum(["start", "center", "end", "space-between"]).optional() }).refine(hasChange, "変更するレイアウトを指定してください"),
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
  remove_font: idInput,
  list_variables: z.strictObject({}),
  add_variable: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("number"), name: z.string().min(1).optional(), value: z.number().finite().nonnegative().optional() }),
    z.strictObject({ type: z.literal("font"), name: z.string().min(1).optional(), family: z.string().min(1).optional(), weight: z.number().int().optional() }),
  ]),
  update_variable: z.strictObject({ id, name: z.string().min(1).optional(), value: z.number().finite().nonnegative().optional(),
    themes: z.record(z.string().min(1), z.number().finite().nonnegative().nullable()).optional(), family: z.string().min(1).optional(), weight: z.number().int().optional() })
    .refine(hasChange, "変更する属性を指定してください"),
  remove_variable: idInput,
  bind_variable: z.strictObject({ id, target: z.enum(["cornerRadius", "strokeWidth", "fontSize", "font"]), variableId: id.nullable() }),
  list_themes: z.strictObject({}),
  set_themes: z.strictObject({ themes: z.array(z.string().trim().min(1)) }),
  rename_theme: z.strictObject({ from: z.string().min(1), to: z.string().trim().min(1) }),
  set_palette_theme_color: z.strictObject({ id, theme: z.string().min(1), color: hexColor.nullable() }),
  set_frame_theme: z.strictObject({ id, theme: z.string().min(1).nullable() }),
  search_icons: z.strictObject({ query: z.string(), library: iconLibrary.optional(), limit: z.number().int().min(1).max(200).optional() }),
  set_note: z.strictObject({ id, content: z.string().optional(), exportable: z.boolean().optional() }).refine(hasChange, "変更する属性を指定してください"),
  set_icon: z.strictObject({ id, icon: z.string().min(1).optional(), color: color.optional(), strokeWidth: iconStrokeWidth.optional() }).refine(hasChange, "変更する属性を指定してください"),
  set_border: z.strictObject({ id, border }),
  set_image_style: z.strictObject({ id, fit: z.enum(["cover", "contain", "fill"]).optional(), focalPoint: focalPoint.optional(),
    cornerRadii: cornerRadii.optional() }).refine(hasChange, "変更するスタイルを指定してください"),
  set_image_filters: z.strictObject({ id, filters: filters.refine((value) => Object.keys(value).length > 0, "変更するフィルターを指定してください") }),
  set_text_style: z.strictObject({ id, fontSize: z.number().optional(), color: color.optional(),
    textAlign: z.enum(["left", "center", "right"]).optional(), fontFamily: z.string().min(1).optional(),
    fontWeight: z.number().optional(), lineHeight: z.number().optional(), letterSpacing: z.number().optional() }).refine(hasChange, "変更するスタイルを指定してください"),
  set_text_marks: z.strictObject({ id, marks: z.array(z.strictObject({ start: z.number(), end: z.number(), color: color.optional(),
    fontWeight: z.number().optional(), underline: z.literal(true).optional(), code: z.literal(true).optional() })) }),
  batch: z.strictObject({ operations: z.array(z.strictObject({ method: z.string().min(1), args: z.record(z.string(), z.unknown()).optional() })).min(1).max(5000) }),
  delete_element: idInput,
  duplicate_element: idInput,
  list_components: z.strictObject({}),
  create_component: z.strictObject({ sourceId: id, name: z.string().min(1) }),
  rename_component: z.strictObject({ id, name: z.string().min(1) }),
  remove_component: idInput,
  duplicate_component: idInput,
  add_instance: z.strictObject({ componentRef: id, variant: variantValues.optional(), name: z.string().optional(), parentId: id.optional(), x: z.number(), y: z.number(), width: z.number().finite().positive().optional(), height: z.number().finite().positive().optional() }),
  set_instance_override: z.strictObject({ id, childId: id, ...overrideAttributes })
    .refine((value) => Object.keys(value).some((key) => key !== "id" && key !== "childId"), "変更する属性を指定してください"),
  reset_instance_override: z.strictObject({ id, childId: id, keys: overrideKeys }),
  detach_instance: idInput,
  set_component_slot: z.strictObject({ componentId: id, nodeId: id, slot: z.boolean() }),
  add_component_property: z.strictObject({ componentId: id, name: z.string().min(1), values: z.array(z.string().min(1)).min(1) }),
  update_component_property: z.strictObject({ componentId: id, name: z.string().min(1), newName: z.string().min(1).optional(), values: z.array(z.string().min(1)).min(1).optional(), renames: z.record(z.string(), z.string().min(1)).optional() })
    .refine((value) => value.newName !== undefined || value.values !== undefined || value.renames !== undefined, "変更する内容を指定してください"),
  remove_component_property: z.strictObject({ componentId: id, name: z.string().min(1) }),
  add_component_variant: z.strictObject({ componentId: id, values: variantValues }),
  remove_component_variant: z.strictObject({ componentId: id, values: variantValues }),
  set_component_variant_override: z.strictObject({ componentId: id, values: variantValues, childId: id, ...overrideAttributes })
    .refine((value) => Object.keys(value).some((key) => !["componentId", "values", "childId"].includes(key)), "変更する属性を指定してください"),
  reset_component_variant_override: z.strictObject({ componentId: id, values: variantValues, childId: id, keys: overrideKeys }),
  set_instance_variant: z.strictObject({ id, values: variantValues }),
  fill_slot: z.strictObject({ id, slotId: id, nodeIds: z.array(id) }),
  reset_slot: z.strictObject({ id, slotId: id }),
} as const;
