import { mapChildGroups } from "@/document/childGroups.ts";
import { type Border, type BoxStyle, type Color, type ComponentDefinition, type Document, type DocumentNode, type Fill, HEX_COLOR_PATTERN, type InstanceOverride, type PaletteColor, type Shadow, type ShapeStyle, type Stroke, type TextMark, type TextStyle } from "@/document/types.ts";

/** 直接の 6/8桁 HEX かパレット参照かを判定する。 */
export function validColor(value: unknown): value is Color {
  if (typeof value === "string") return HEX_COLOR_PATTERN.test(value);
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const ref = value as Record<string, unknown>;
  return ref.type === "palette" && typeof ref.id === "string" && ref.id.trim().length > 0;
}

/**
 * `value`（色・塗り・スタイル・影・装飾など、色を含む値）の中の参照が文書のパレットにない色を指していれば、その理由を返す。
 * 色を変えるコマンドは、形の検証に加えてこれを通す。
 */
export function paletteReferenceIssue(document: Document, value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const { type, id } = value as { type?: unknown; id?: unknown };
  if (type === "palette") return document.palette.some((item) => item.id === id) ? null : `参照先のパレット色が見つかりません: ${String(id)}`;
  for (const item of Object.values(value)) {
    const issue = paletteReferenceIssue(document, item);
    if (issue) return issue;
  }
  return null;
}

/**
 * 色参照を解決して 6/8桁 HEX を返す。`theme` を渡すと、そのテーマの値があればそれを使い、なければ `color`（最初のテーマの値）を使う。
 * 参照先が見つからない場合は不透明な黒を返す（検証済み文書では発生しない）。
 */
export function resolveColor(color: Color, palette: readonly PaletteColor[], theme?: string): string {
  if (typeof color === "string") return color;
  const item = palette.find((entry) => entry.id === color.id);
  if (!item) return "#000000";
  return (theme === undefined ? undefined : item.themes?.[theme]) ?? item.color;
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

function mapFill(fill: Fill, map: (color: Color) => Color): Fill {
  if (fill === null) return null;
  if (typeof fill === "string" || fill.type === "palette") return map(fill);
  let changed = false;
  const stops = fill.stops.map((stop) => {
    const color = map(stop.color);
    if (color !== stop.color) changed = true;
    return color === stop.color ? stop : { ...stop, color };
  });
  return changed ? { ...fill, stops } : fill;
}

function mapStroke(stroke: Stroke | null, map: (color: Color) => Color): Stroke | null {
  if (stroke === null) return null;
  const color = map(stroke.color);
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
  for (const side of ["top", "right", "bottom", "left"] as const) {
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
  const color = map(style.color);
  return color === style.color ? style : { ...style, color };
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

// 上書きは要素と同じ形の差分なので、色を持つ位置（`color` の属性と、単色の `fill`）を同じ形でたどる。
function mapOverrideValue(value: unknown, key: string | undefined, map: (color: Color) => Color): unknown {
  if (value === null || value === undefined) return value;
  const isColor = typeof value === "string" || (typeof value === "object" && (value as { type?: unknown }).type === "palette");
  if ((key === "color" || key === "fill") && isColor) return map(value as Color);
  if (Array.isArray(value)) {
    const items = value.map((item) => mapOverrideValue(item, undefined, map));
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

function mapOverride(override: InstanceOverride, map: (color: Color) => Color): InstanceOverride {
  return mapOverrideValue(override, undefined, map) as InstanceOverride;
}

function mapChildren(nodes: DocumentNode[], map: (color: Color) => Color): DocumentNode[] {
  let changed = false;
  const result = nodes.map((node) => {
    const next = mapNode(node, map);
    if (next !== node) changed = true;
    return next;
  });
  return changed ? result : nodes;
}

function mapNode(node: DocumentNode, map: (color: Color) => Color): DocumentNode {
  const shadows = mapShadows(node.shadows, map);
  switch (node.type) {
    case "rectangle": {
      const style = mapBoxStyle(node.style, map);
      return style === node.style && shadows === node.shadows ? node : { ...node, style, shadows };
    }
    case "ellipse":
    case "path": {
      const style = mapShapeStyle(node.style, map);
      return style === node.style && shadows === node.shadows ? node : { ...node, style, shadows };
    }
    case "frame": {
      const style = mapBoxStyle(node.style, map);
      const children = mapChildren(node.children, map);
      return style === node.style && shadows === node.shadows && children === node.children ? node : { ...node, style, shadows, children };
    }
    case "text": {
      const style = mapTextStyle(node.style, map);
      const marks = mapMarks(node.marks, map);
      return style === node.style && shadows === node.shadows && marks === node.marks ? node : { ...node, style, shadows, ...(marks === undefined ? {} : { marks }) };
    }
    case "image":
    case "note":
      return shadows === node.shadows ? node : { ...node, shadows };
    case "icon": {
      const color = map(node.style.color);
      return color === node.style.color && shadows === node.shadows ? node : { ...node, shadows, style: { ...node.style, color } };
    }
    case "instance": {
      const overrides = mapOverrides(node.overrides, map);
      const mapped = overrides === node.overrides && shadows === node.shadows ? node : { ...node, shadows, overrides };
      // slot に差し替えた中身の色も文書の一部として変える。
      return mapChildGroups(mapped, (nodes) => mapChildren(nodes, map));
    }
  }
}

function mapOverrides(overrides: Record<string, InstanceOverride>, map: (color: Color) => Color): Record<string, InstanceOverride> {
  let changed = false;
  const result: Record<string, InstanceOverride> = {};
  for (const [key, override] of Object.entries(overrides)) {
    const next = mapOverride(override, map);
    if (next !== override) changed = true;
    result[key] = next;
  }
  return changed ? result : overrides;
}

function mapComponent(component: ComponentDefinition, map: (color: Color) => Color): ComponentDefinition {
  const node = mapNode(component.node, map);
  const variants = component.variants?.map((variant) => {
    const overrides = mapOverrides(variant.overrides, map);
    return overrides === variant.overrides ? variant : { ...variant, overrides };
  });
  const variantsChanged = variants !== undefined && variants.some((variant, index) => variant !== component.variants![index]);
  if (node === component.node && !variantsChanged) return component;
  return { ...component, node, ...(variantsChanged ? { variants } : {}) };
}

/** 文書内のすべての色へ `map` を適用する。変更がなければ入力と同じ参照を返す。 */
export function mapDocumentColors(document: Document, map: (color: Color) => Color): Document {
  const children = mapChildren(document.children, map);
  let componentsChanged = false;
  const components = document.components.map((component) => {
    const mapped = mapComponent(component, map);
    if (mapped !== component) componentsChanged = true;
    return mapped;
  });
  if (children === document.children && !componentsChanged) return document;
  return { ...document, children, ...(componentsChanged ? { components } : {}) };
}

/** 文書内のすべての色参照を解決し、直接 HEX に変換した文書を返す（編集画面と PNG で共通）。 */
export function resolveDocumentColors(document: Document): Document {
  const palette = document.palette;
  return mapDocumentColors(document, (color) => resolveColor(color, palette));
}

/** 指定したパレット色への参照をすべて解決済み HEX へ置き換える。参照がなければ入力と同じ参照を返す。 */
export function detachPaletteReferences(document: Document, id: string): Document {
  const entry = document.palette.find((item) => item.id === id);
  if (!entry) return document;
  return mapDocumentColors(document, (color) => (typeof color !== "string" && color.id === id ? entry.color : color));
}
