import assert from "node:assert/strict";

import { type Color, type ComponentDefinition, DEFAULT_FRAME_STYLE, DEFAULT_ICON_STYLE, DEFAULT_IMAGE_STYLE, DEFAULT_RECTANGLE_STYLE, DEFAULT_TEXT_STYLE, type Document, type DocumentNode, type EllipseNode, type FrameNode, type IconNode, type ImageNode, type InstanceNode, newNodeAttributes, type NoteNode, type Padding, type PaletteColor, type PathNode, type RectangleNode, type TextNode } from "../../src/document/types.ts";

type NodeOverrides<T extends DocumentNode> = Omit<Partial<T>, "style"> & { style?: T extends { style: infer Style } ? Partial<Style> : never };
export const corners = (radius: number) => ({ topLeft: radius, topRight: radius, bottomRight: radius, bottomLeft: radius });

/** テスト用の色解決。HEX はそのまま、参照は不透明な黒へ解決する。 */
export const resolveHex = (color: Color): string => (typeof color === "string" ? color : "#000000");

type SuccessResult<T> = { readonly type: "Success"; readonly value: T };
type FailureResult<E> = { readonly type: "Failure"; readonly error: E };

export function success<T>(result: SuccessResult<T> | FailureResult<unknown>): T {
  if (result.type === "Failure") assert.fail(`成功を期待しましたが失敗しました: ${String(result.error)}`);
  return result.value;
}

export function failure<E>(result: SuccessResult<unknown> | FailureResult<E>): E {
  if (result.type === "Success") assert.fail("失敗を期待しましたが成功しました");
  return result.error;
}

/** 値があることを確かめて読む。 */
export function defined<T>(value: T): NonNullable<T> {
  if (value === undefined || value === null) assert.fail("値を期待しましたがありませんでした");
  return value;
}

/** 型に合わない入力。断られることを確かめるテストで、わざと渡すときだけ使う。 */
export function mistyped<T>(value: unknown): T {
  return value as T;
}

/** 種類を確かめて、その種類の要素として読む。 */
export function nodeOf<Type extends DocumentNode["type"]>(node: DocumentNode | null | undefined, type: Type): Extract<DocumentNode, { type: Type }> {
  if (node?.type !== type) assert.fail(`${type} を期待しましたが ${node?.type ?? "要素なし"} でした`);
  return node as Extract<DocumentNode, { type: Type }>;
}

export function document(...children: DocumentNode[]): Document {
  return { version: 1, children, palette: [], spacing: [], components: [] };
}

export function paletteColor(overrides: Partial<PaletteColor> = {}): PaletteColor {
  return { id: "pc1", name: "アクセント", color: "#ff0000", ...overrides };
}

export function component(overrides: Partial<ComponentDefinition> = {}): ComponentDefinition {
  return { id: "cp1", name: "ボタン", node: frame({ id: "component-root" }), ...overrides };
}

export const sides = (value: number): Padding => ({ top: value, right: value, bottom: value, left: value });

/** 余白は全辺共通の数値でも渡せる（4辺にそろえる）。 */
export function frame({ style, padding = 0, ...overrides }: Omit<NodeOverrides<FrameNode>, "padding"> & { padding?: number | Padding } = {}): FrameNode {
  return {
    id: "frame", name: "画面", type: "frame", x: 0, y: 0, width: 300, height: 200, ...newNodeAttributes(),
    style: { ...structuredClone(DEFAULT_FRAME_STYLE), ...style }, clipContent: true,
    layoutMode: "none", padding: typeof padding === "number" ? sides(padding) : padding, gap: 0, layoutWrap: false, alignItems: "start", justifyContent: "start",
    children: [], ...overrides,
  };
}

export function rectangle({ style, ...overrides }: NodeOverrides<RectangleNode> = {}): RectangleNode {
  return {
    id: "rectangle", name: "矩形", type: "rectangle", x: 0, y: 0, width: 100, height: 50, ...newNodeAttributes(), isMask: false,
    style: { ...structuredClone(DEFAULT_RECTANGLE_STYLE), ...style }, ...overrides,
  };
}

export function ellipse({ style, ...overrides }: NodeOverrides<EllipseNode> = {}): EllipseNode {
  return {
    id: "ellipse", name: "楕円", type: "ellipse", x: 0, y: 0, width: 100, height: 100, ...newNodeAttributes(), isMask: false,
    style: { fill: "#f3d9c8", stroke: { color: "#d9bbaa", width: 1 }, ...style }, ...overrides,
  };
}

export function path({ style, ...overrides }: NodeOverrides<PathNode> = {}): PathNode {
  return {
    id: "path", name: "パス", type: "path", x: 0, y: 0, width: 100, height: 100, ...newNodeAttributes(),
    commands: [{ kind: "move", x: 0, y: 0 }, { kind: "line", x: 1, y: 0 }, { kind: "line", x: 0.5, y: 1 }, { kind: "close" }],
    fillRule: "nonzero", style: { fill: "#f3d9c8", stroke: { color: "#d9bbaa", width: 1 }, ...style }, ...overrides,
  };
}

export function text({ style, ...overrides }: NodeOverrides<TextNode> = {}): TextNode {
  return {
    id: "text", name: "テキスト", type: "text", x: 0, y: 0, width: 200, height: 40, ...newNodeAttributes(),
    content: "テキスト", style: { ...DEFAULT_TEXT_STYLE, ...style }, ...overrides,
  };
}

export function image({ style, ...overrides }: NodeOverrides<ImageNode> = {}): ImageNode {
  return {
    id: "image", name: "画像", type: "image", x: 0, y: 0, width: 100, height: 100, ...newNodeAttributes(),
    source: "data:image/png;base64,aGVsbG8=", style: { ...structuredClone(DEFAULT_IMAGE_STYLE), ...style }, ...overrides,
  };
}

export function icon({ style, ...overrides }: NodeOverrides<IconNode> = {}): IconNode {
  return {
    id: "icon", name: "アイコン", type: "icon", x: 0, y: 0, width: 24, height: 24, ...newNodeAttributes(),
    library: "lucide", icon: "house", style: { ...DEFAULT_ICON_STYLE, ...style }, ...overrides,
  };
}

export function note(overrides: Partial<NoteNode> = {}): NoteNode {
  return {
    id: "note", name: "メモ", type: "note", x: 0, y: 0, width: 240, height: 40, ...newNodeAttributes(), heightConstraint: { mode: "hug" },
    content: "メモ", exportable: false, ...overrides,
  };
}

export function instance(overrides: Partial<InstanceNode> = {}): InstanceNode {
  return {
    id: "instance", name: "インスタンス", type: "instance", componentRef: "cp1", overrides: {},
    x: 0, y: 0, width: 100, height: 50, ...newNodeAttributes(),
    ...overrides,
  };
}
