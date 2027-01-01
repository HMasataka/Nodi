import { mapDocumentNodes } from "@/document/documentNodes.ts";
import { mapDocumentOverrides } from "@/document/overrides.ts";
import { type Border, type BoxStyle, type Color, type Document, type DocumentNode, type Fill, HEX_COLOR_PATTERN, type InstanceOverride, type PaletteColor, type Shadow, type ShapeStyle, SIDES, type Stroke, type TextMark, type TextStyle } from "@/document/types.ts";

/** 直接の 6/8桁 HEX か。パレットの色そのもののように、参照を使えない場所の値を確かめる。 */
export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR_PATTERN.test(value);
}

/** 直接の 6/8桁 HEX かパレット参照かを判定する。 */
export function validColor(value: unknown): value is Color {
  if (typeof value === "string") return isHexColor(value);
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const ref = value as Record<string, unknown>;
  return ref.type === "palette" && typeof ref.id === "string" && ref.id.trim().length > 0;
}

/** `value`（要素や、色を含む値）の中に、そのパレット色への参照があるか。 */
function hasPaletteReference(value: unknown, id: string): boolean {
  if (!value || typeof value !== "object") return false;
  const ref = value as { type?: unknown; id?: unknown };
  return ref.type === "palette" ? ref.id === id : Object.values(value).some((item) => hasPaletteReference(item, id));
}

/**
 * `value`（色・塗り・スタイル・影・装飾など、色を含む値）の中の参照が文書のパレットにない色を指していれば、その理由を返す。
 * 削除済みの色は、変える前の値 `current` がすでに参照しているときだけ認める。
 * 色を変えるコマンドは、形の検証に加えてこれを通す。
 */
export function paletteReferenceIssue(document: Document, value: unknown, current?: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const { type, id } = value as { type?: unknown; id?: unknown };
  if (type === "palette") {
    const color = document.palette.find((item) => item.id === id);
    if (!color) return `参照先のパレット色が見つかりません: ${String(id)}`;
    return color.deleted && !hasPaletteReference(current, color.id) ? `削除済みのパレット色は参照できません: ${color.id}` : null;
  }
  for (const item of Object.values(value)) {
    const issue = paletteReferenceIssue(document, item, current);
    if (issue) return issue;
  }
  return null;
}

/**
 * 色参照を解決して 6/8桁 HEX を返す。`theme` を渡すと、そのテーマの値があればそれを使い、なければ `color`（最初のテーマの値）を使う。
 * 参照先が見つからない場合は不透明な黒を返す（検証済み文書では発生しない）。
 * @internal
 */
export function resolveColor(color: Color, palette: readonly PaletteColor[], theme?: string): string {
  if (typeof color === "string") return color;
  const item = palette.find((entry) => entry.id === color.id);
  if (!item) return "#000000";
  return (theme === undefined ? undefined : item.themes?.[theme]) ?? item.color;
}

/** テーマでの色の値。既定（最初）のテーマと、値を持たないテーマでは色そのものの値を使う。 */
export function themeColorValue(color: PaletteColor, theme: string | undefined, themes: readonly string[]): string {
  return theme === undefined || theme === themes[0] ? color.color : color.themes?.[theme] ?? color.color;
}

/** テーマに沿って色参照を解決する関数。`withTheme` で、テーマを指定したフレームとその子孫に使う解決関数を作る。 */
export interface ThemedColorResolver {
  (color: Color): string;
  readonly theme: string | undefined;
  withTheme(theme: string | undefined): ThemedColorResolver;
}

/** 編集画面と PNG 書き出しが共用する色の解決関数を作る。 */
export function createColorResolver(palette: readonly PaletteColor[], theme?: string): ThemedColorResolver {
  const resolve = (color: Color) => resolveColor(color, palette, theme);
  const withTheme = (next: string | undefined): ThemedColorResolver => next === undefined || next === theme ? resolver : createColorResolver(palette, next);
  const resolver: ThemedColorResolver = Object.assign(resolve, { theme, withTheme });
  return resolver;
}

function mapFill<F extends Fill>(fill: F, map: (color: Color) => Color): F;
function mapFill(fill: Fill, map: (color: Color) => Color): Fill {
  if (fill === null) return null;
  if (Array.isArray(fill)) {
    const paints = fill.map((paint) => mapFill(paint, map));
    return paints.every((paint, index) => paint === fill[index]) ? fill : paints;
  }
  if (typeof fill === "string" || fill.type === "palette") return map(fill);
  if (fill.type === "pattern") {
    const color = map(fill.color);
    const background = fill.background === null ? null : map(fill.background);
    return color === fill.color && background === fill.background ? fill : { ...fill, color, background };
  }
  let changed = false;
  const stops = fill.stops.map((stop) => {
    const color = map(stop.color);
    if (color !== stop.color) changed = true;
    return color === stop.color ? stop : { ...stop, color };
  });
  return changed ? { ...fill, stops } : fill;
}

function mapStroke<S extends Stroke>(stroke: S | null, map: (color: Color) => Color): S | null {
  if (stroke === null) return null;
  const color = mapFill(stroke.color, map);
  return color === stroke.color ? stroke : { ...stroke, color };
}

function mapShadows(shadows: Shadow[], map: (color: Color) => Color): Shadow[] {
  let changed = false;
  const result = shadows.map((shadow) => {
    const color = map(shadow.color);
    if (color === shadow.color) return shadow;
    changed = true;
    return { ...shadow, color };
  });
  return changed ? result : shadows;
}

function mapBorder(border: Border, map: (color: Color) => Color): Border {
  let changed = false;
  const result: Border = {};
  for (const side of SIDES) {
    const edge = border[side];
    if (!edge) continue;
    const color = map(edge.color);
    result[side] = color === edge.color ? edge : { ...edge, color };
    if (result[side] !== edge) changed = true;
  }
  return changed ? result : border;
}

function mapShapeStyle(style: ShapeStyle, map: (color: Color) => Color): ShapeStyle {
  const fill = mapFill(style.fill, map);
  const stroke = mapStroke(style.stroke, map);
  return fill === style.fill && stroke === style.stroke ? style : { ...style, fill, stroke };
}

function mapBoxStyle(style: BoxStyle, map: (color: Color) => Color): BoxStyle {
  const fill = mapFill(style.fill, map);
  const stroke = mapStroke(style.stroke, map);
  const border = mapBorder(style.border, map);
  return fill === style.fill && stroke === style.stroke && border === style.border ? style : { ...style, fill, stroke, border };
}

function mapTextStyle(style: TextStyle, map: (color: Color) => Color): TextStyle {
  const color = mapFill(style.color, map);
  const stroke = mapStroke(style.stroke, map);
  return color === style.color && stroke === style.stroke ? style : { ...style, color, stroke };
}

function mapMarks(marks: TextMark[] | undefined, map: (color: Color) => Color): TextMark[] | undefined {
  if (marks === undefined) return undefined;
  let changed = false;
  const result = marks.map((mark) => {
    if (mark.color === undefined) return mark;
    const color = map(mark.color);
    if (color !== mark.color) changed = true;
    return color === mark.color ? mark : { ...mark, color };
  });
  return changed ? result : marks;
}

// 上書きは要素と同じ形の差分なので、色を持つ位置（`color` の属性と、単色か、重ねた塗りの中の単色の `fill`）を同じ形でたどる。
function mapOverrideValue(value: unknown, key: string | undefined, map: (color: Color) => Color): unknown {
  if (value === null || value === undefined) return value;
  const isColor = typeof value === "string" || (typeof value === "object" && (value as { type?: unknown }).type === "palette");
  if ((key === "color" || key === "fill") && isColor) return map(value as Color);
  if (Array.isArray(value)) {
    const items = value.map((item) => mapOverrideValue(item, key === "fill" ? key : undefined, map));
    return items.every((item, index) => item === value[index]) ? value : items;
  }
  if (typeof value !== "object") return value;
  let changed = false;
  const result: Record<string, unknown> = {};
  for (const [name, item] of Object.entries(value)) {
    result[name] = mapOverrideValue(item, name, map);
    if (result[name] !== item) changed = true;
  }
  return changed ? result : value;
}

/** 要素そのものの色へ `map` を適用する。子と上書きは変えない。 */
function mapNodeColors(node: DocumentNode, map: (color: Color) => Color): DocumentNode {
  const shadows = mapShadows(node.shadows, map);
  switch (node.type) {
    case "rectangle":
    case "frame": {
      const style = mapBoxStyle(node.style, map);
      return style === node.style && shadows === node.shadows ? node : { ...node, style, shadows };
    }
    case "ellipse":
    case "path": {
      const style = mapShapeStyle(node.style, map);
      return style === node.style && shadows === node.shadows ? node : { ...node, style, shadows };
    }
    case "text": {
      const style = mapTextStyle(node.style, map);
      const marks = mapMarks(node.marks, map);
      return style === node.style && shadows === node.shadows && marks === node.marks ? node : { ...node, style, shadows, ...(marks === undefined ? {} : { marks }) };
    }
    case "icon": {
      const color = map(node.style.color);
      return color === node.style.color && shadows === node.shadows ? node : { ...node, shadows, style: { ...node.style, color } };
    }
    case "image":
    case "note":
    case "instance":
      return shadows === node.shadows ? node : { ...node, shadows };
  }
}

/** 文書内のすべての色（上書きと組み合わせの差分を含む）へ `map` を適用する。変更がなければ入力と同じ参照を返す。 */
export function mapDocumentColors(document: Document, map: (color: Color) => Color): Document {
  return mapDocumentOverrides(mapDocumentNodes(document, (node) => mapNodeColors(node, map)),
    (override) => mapOverrideValue(override, undefined, map) as InstanceOverride);
}
