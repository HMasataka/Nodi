import { BATCH_EXCLUDED_METHODS } from "@/agent/contracts.ts";
import { canBlurBackdrop } from "@/document/backdrop.ts";
import { isMaskable } from "@/document/masks.ts";
import { overrideValueIssues } from "@/persistence/format.ts";
import { Result } from "@praha/byethrow";
import { documentPages, pageOf, topLevelPage } from "@/document/pages.ts";

import { checkLayout } from "@/document/layoutCheck.ts";
import { childNodes } from "@/document/childGroups.ts";
import { compactPadding } from "@/document/padding.ts";
import { fontByteLength } from "@/document/fonts.ts";
import type { FontSubsetter } from "@/document/fontSubset.ts";
import { importSvgIcon } from "@/document/commands/svgImport.ts";
import { missingCharacters } from "@/document/fontCharacters.ts";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { sameGeometry } from "@/document/geometry.ts";
import { skewAttributes } from "@/document/transform.ts";
import type { SvgIcon } from "@/document/svgPath.ts";
import { addComponentProperty, addComponentVariant, addFont, addNode, type AddNodeInput, addPage, addPaletteColor, addSpacingToken, addTextStyle, addVariable, type AddVariableInput, applyTextStyle, bindVariable, combineShapes, createComponent, createInstance, type CreateInstanceInput, deleteNode, detachInstance, duplicateComponent, duplicateNode, duplicatePaletteColor, expandRepeat, fillSlot, type FlipPatch, type FrameLayoutPatch, type IconPatch, type InstanceOverridePatch, type InteractionsPatch, type LayerDirection, type LayoutPositioning, moveNode, movePage, type NotePatch, removeComponent, removeComponentProperty, removeComponentVariant, removeFont, removePage, removePaletteColor, removeSpacingToken, removeTextStyle, removeVariable, renameComponent, renameNode, renamePage, renamePaletteColor, renameSpacingToken, renameTheme, renameVariable, reorderNode, reparentNode, type ReparentOptions, resetComponentVariantOverride, resetInstanceOverride, resetSlot, setAnnotation, setBackdropBlur, setBlendMode, setBlur, setBorder, setComponentSlot, setComponentVariantOverride, setFlip, setFontVariable, setFrameLayout, setFrameStyle, setFrameTheme, setGrain, setIcon, setImageFilters, setImageStyle, setInstanceOverride, setInstanceVariant, setInteractions, setLayoutPositioning, setMask, setNodeGeometry, setNodeSizeConstraint, setNodeStyle, setNote, setNumberVariable, setNumberVariableTheme, setOpacity, setPaletteColor, setPaletteThemeColor, setPath, setPinnedEdge, setRepeat, setRotation, setShadows, setSkew, setSpacingToken, setTextContent, setTextMarks, setTextStyle, setThemes, setVisible, type SharedTextStylePatch, type SizeAxis, type SkewPatch, subsetFont, updateComponentProperty, updateTextStyle } from "@/document/commands/index.ts";
import { type BlendMode, type Border, type ComponentDefinition, DEFAULT_ICON_LIBRARY, type Document, type DocumentNode, type EmbeddedFont, type FrameStyle, type Geometry, type Grain, type GridColumn, type IconLibrary, type ImageFilters, type ImageStylePatch, type InstanceNode, type InstanceOverride, type Interactions, type NoteNode, type Padding, type PaletteColor, type PathFillRule, type PinnedEdge, type RectangleStyle, type Repeat, type Shadow, type ShapeOperation, type SizeConstraint, type SpacingToken, TEXT_FONT_FAMILIES, type TextMark, type TextStylePatch, type TextStyleUse, type VariableRefs, type VariableTarget, type VectorPathCommand } from "@/document/types.ts";
import { compareElementRevisions, measureElementAtRevision, measureRelativeAtRevision } from "@/document/measure.ts";
import { type DocumentHistory, listRevisions } from "@/document/history.ts";
import { iconLibraryVersion, searchIcons } from "@/document/iconLibrary.ts";
import { type LayoutMeasure, resolveDocumentLayout } from "@/document/layout.ts";
import { resolvedGap, resolvedPadding } from "@/document/spacing.ts";

export interface ElementReference {
  /** 要素のあるページの ID。ページを分けた文書だけに入る。 */
  page?: string;
  id: string;
  name: string;
  path: string;
  parentId: string | null;
  type: DocumentNode["type"];
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  /** 横・縦に傾けているときだけ、角度（度）で入る。 */
  skewX?: number;
  skewY?: number;
  /** 左右・上下に裏返しているときだけ true で入る。 */
  flipX?: true;
  flipY?: true;
  /** 要素自身に付けた注記。付けているときだけ入る。 */
  annotation?: string;
  /** 要素自身に付けた、操作で起きること。 */
  interactions?: Interactions;
  visible: boolean;
  opacity: number;
  shadows: Shadow[];
  blur: number;
  /** 背景をぼかしているときだけ入る。 */
  backdropBlur?: number;
  blendMode?: BlendMode;
  grain?: Grain;
  isMask?: boolean;
  content?: string;
  /** 属性ごとに参照している変数の ID。 */
  variableRefs?: VariableRefs;
  /** 使っている文字スタイル。`changed` の項目は要素の値を使う。 */
  textStyle?: TextStyleUse;
  style?: Exclude<DocumentNode, InstanceNode | NoteNode>["style"];
  /** メモを重なるフレームの PNG 書き出しに含めるか。 */
  exportable?: boolean;
  border?: Border;
  marks?: TextMark[];
  commands?: VectorPathCommand[];
  fillRule?: PathFillRule;
  library?: IconLibrary;
  icon?: string;
  clipContent?: boolean;
  layoutMode?: FrameLayoutPatch["layoutMode"];
  /** 4辺が同じなら数値、辺ごとに違えば4辺。 */
  padding?: number | Padding;
  gap?: number;
  paddingRef?: string;
  gapRef?: string;
  /** 横並びの子を次の行へ折り返すとき true。 */
  layoutWrap?: true;
  rowGap?: number;
  gridColumns?: GridColumn[];
  gridRowHeight?: number;
  theme?: string;
  source?: string;
  componentRef?: string;
  overrides?: Record<string, InstanceOverridePatch>;
  /** slot に差し替えた中身の、直下の要素の ID。中身の要素は要素一覧にも並び、parentId はこのインスタンス。 */
  slots?: Record<string, string[]>;
  /** インスタンスが選んだ組み合わせ。 */
  variant?: Record<string, string>;
  slot?: true;
  repeat?: Repeat;
  /** 自動レイアウトの中で並びから外して絶対位置に置くとき "absolute"。 */
  /** 埋め込んだフォントに字形がなく、既定の書体で描かれる文字。 */
  missingCharacters?: string;
  layoutPositioning?: "absolute";
  pinnedEdge?: PinnedEdge;
  /** 既定（固定）以外のサイズモード。 */
  widthConstraint?: SizeConstraint;
  heightConstraint?: SizeConstraint;
  /** 自動レイアウトや内容に合わせたあとの、親基準の位置と大きさ。格納値と違うときだけ入る。 */
  resolved?: Geometry;
}

function overridesSnapshot(overrides: Record<string, InstanceOverride>): Record<string, InstanceOverridePatch> {
  return Object.fromEntries(Object.entries(overrides).map(([key, override]) =>
    [key, structuredClone(typeof override.padding === "object" && override.padding !== null ? { ...override, padding: compactPadding(override.padding as Padding) } : override)]));
}

/** コンポーネント定義の参照。属性と組み合わせ（差分の余白は要素の参照と同じ形）も返す。 */
export function componentSnapshot(component: ComponentDefinition) {
  return {
    id: component.id, name: component.name, node: structuredClone(component.node),
    ...(component.properties ? { properties: structuredClone(component.properties) } : {}),
    ...(component.variants ? { variants: component.variants.map((variant) => ({ values: { ...variant.values }, overrides: overridesSnapshot(variant.overrides) })) } : {}),
  };
}

export interface EditorPort {
  getDocument(): Document;
  getHistory(): DocumentHistory;
  getSelectedId(): string | null;
  /** 画面に表示しているページ。省略時は、最上位に足す要素を先頭のページに置く。 */
  getPage?(): string;
  apply(document: Document): void;
  canEdit?(): Result.Result<void, Error>;
  focus?(id: string): Result.Result<FocusedViewport, Error>;
  /** テキストの寸法を測る関数。省略時はテキストも格納サイズのまま解決する。 */
  measure?: LayoutMeasure;
  /** false なら要素の情報に解決後の位置と大きさ（resolved）を入れない。まとめて実行の途中で、毎回文書全体を解決しないため。 */
  resolveGeometry?: boolean;
}

/** まとめて実行する1つの操作。`args` の中の "$0"・"$0.x" は、前の操作の結果を指す。 */
export interface BatchOperation { method: string; args?: Record<string, unknown> }
type Dispatch = (api: AgentApi, method: string, args: unknown) => { ok: boolean; data?: unknown; error?: string };

const REFERENCE = /^\$(\d+)((?:\.[A-Za-z0-9_]+)*)$/;

/**
 * "$n" を n 番目の結果の id に、"$n.a.b" を結果の a.b に置き換える。"$$" で始まる文字列は先頭の $ を1つ外した文字列にする。
 * まだ実行していない操作や、結果にない値を指すとエラーにする。
 */
export function resolveBatchReferences(value: unknown, results: readonly unknown[]): Result.Result<unknown, Error> {
  if (typeof value === "string") {
    if (value.startsWith("$$")) return Result.succeed(value.slice(1));
    const match = REFERENCE.exec(value);
    if (!match) return Result.succeed(value);
    const index = Number(match[1]);
    if (index >= results.length) return Result.fail(new Error(`まだ実行していない操作の結果を参照しています: ${value}`));
    const path = match[2] === "" ? ["id"] : match[2].slice(1).split(".");
    let current: unknown = results[index];
    for (const key of path) {
      if (!current || typeof current !== "object" || !Object.prototype.hasOwnProperty.call(current, key)) return Result.fail(new Error(`操作の結果に ${path.join(".")} がありません: ${value}`));
      current = (current as Record<string, unknown>)[key];
    }
    return Result.succeed(current);
  }
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (const item of value) {
      const resolved = resolveBatchReferences(item, results);
      if (Result.isFailure(resolved)) return resolved;
      items.push(resolved.value);
    }
    return Result.succeed(items);
  }
  if (value && typeof value === "object") {
    const entries: [string, unknown][] = [];
    for (const [key, item] of Object.entries(value)) {
      const resolved = resolveBatchReferences(item, results);
      if (Result.isFailure(resolved)) return resolved;
      entries.push([key, resolved.value]);
    }
    return Result.succeed(Object.fromEntries(entries));
  }
  return Result.succeed(value);
}

export interface FocusedViewport {
  absolute: { x: number; y: number; width: number; height: number };
  zoom: number;
  scrollLeft: number;
  scrollTop: number;
  screen: { x: number; y: number; width: number; height: number };
}

const coordinates = { unit: "px", localOrigin: "parent", absoluteOrigin: "document" } as const;

/** フォントの情報。データ（source）は大きいので返さず、バイト数だけ返す。 */
export interface FontReference { id: string; family: string; style: EmbeddedFont["style"]; weight: [number, number]; bytes: number }

function fontReference(font: EmbeddedFont): FontReference {
  return { id: font.id, family: font.family, style: font.style, weight: [font.weight[0], font.weight[1]], bytes: fontByteLength(font.source) };
}

function paletteSnapshot(document: Document): PaletteColor[] {
  return (document.palette ?? []).map((color) => ({ ...color }));
}

function customConstraint(constraint: SizeConstraint): SizeConstraint | undefined {
  return constraint.mode === "fixed" && constraint.min === undefined && constraint.max === undefined ? undefined : { ...constraint };
}

// 解決後の文書の要素を ID で引く。インスタンスの中の定義の要素より、文書の要素を先に見つける（先に入れたものを優先する）。
function resolvedGeometries(document: Document, measure?: LayoutMeasure): Map<string, Geometry> {
  const map = new Map<string, Geometry>();
  const visit = (nodes: DocumentNode[]) => {
    for (const node of nodes) {
      if (!map.has(node.id)) map.set(node.id, { x: node.x, y: node.y, width: node.width, height: node.height });
      visit(childNodes(node));
    }
  };
  visit(resolveDocumentLayout(resolveDocumentInstances(document), { measure }).children);
  return map;
}

interface ElementPlace { path: string[]; parentId: string | null; page?: string }

function elementReference(document: Document, node: DocumentNode, { path, parentId, page }: ElementPlace, includeImageSource: boolean, geometry: Geometry | undefined): ElementReference {
  return {
    id: node.id, name: node.name, path: path.join(" › "), parentId, type: node.type, ...(document.pages && page !== undefined ? { page } : {}),
    x: node.x, y: node.y, width: node.width, height: node.height, rotation: node.rotation,
    ...skewAttributes(node.skewX ?? 0, node.skewY ?? 0), ...(node.flipX ? { flipX: true as const } : {}), ...(node.flipY ? { flipY: true as const } : {}),
    ...(node.annotation !== undefined ? { annotation: node.annotation } : {}),
    ...(node.interactions ? { interactions: structuredClone(node.interactions) } : {}),
    visible: node.visible, opacity: node.opacity,
    shadows: node.shadows.map((shadow) => ({ ...shadow })),
    blur: node.blur,
    ...(canBlurBackdrop(node) && node.backdropBlur !== undefined ? { backdropBlur: node.backdropBlur } : {}),
    ...(node.blendMode ? { blendMode: node.blendMode } : {}),
    ...(node.grain ? { grain: node.grain } : {}),
    ...(node.variableRefs && Object.keys(node.variableRefs).length > 0 ? { variableRefs: { ...node.variableRefs } } : {}),
    ...(isMaskable(node) ? { isMask: node.isMask ?? false } : {}),
    ...(node.type === "instance" || node.type === "note" ? {} : { style: structuredClone(node.style) }),
    ...(node.type === "note" ? { content: node.content, exportable: node.exportable } : {}),
    ...(node.type === "rectangle" || node.type === "frame" ? { border: structuredClone(node.style.border) } : {}),
    ...(node.type === "text" ? { content: node.content, ...(node.textStyle ? { textStyle: structuredClone(node.textStyle) } : {}),
      ...(missingCharacters(node, document.fonts) ? { missingCharacters: missingCharacters(node, document.fonts) } : {}),
      ...(node.marks ? { marks: node.marks.map((mark) => ({ ...mark })) } : {}) } : {}),
    ...(node.type === "path" ? { commands: structuredClone(node.commands), fillRule: node.fillRule } : {}),
    ...(node.type === "icon" ? { library: node.library, icon: node.icon } : {}),
    ...(node.type === "frame" ? { clipContent: node.clipContent, layoutMode: node.layoutMode,
      padding: compactPadding(resolvedPadding(document, node)), gap: resolvedGap(document, node),
      ...(node.paddingRef ? { paddingRef: node.paddingRef } : {}), ...(node.gapRef ? { gapRef: node.gapRef } : {}),
      ...(node.layoutWrap ? { layoutWrap: true as const } : {}), ...(node.rowGap === undefined ? {} : { rowGap: node.rowGap }),
      ...(node.gridColumns ? { gridColumns: structuredClone(node.gridColumns) } : {}), ...(node.gridRowHeight === undefined ? {} : { gridRowHeight: node.gridRowHeight }),
      ...(node.theme === undefined ? {} : { theme: node.theme }) } : {}),
    ...(node.type === "image" && includeImageSource ? { source: node.source } : {}),
    ...(node.type === "instance" ? { componentRef: node.componentRef, overrides: overridesSnapshot(node.overrides),
      ...(node.variant ? { variant: { ...node.variant } } : {}),
      ...(node.slots ? { slots: Object.fromEntries(Object.entries(node.slots).map(([key, nodes]) => [key, nodes.map((child) => child.id)])) } : {}) } : {}),
    ...(node.type === "frame" && node.slot ? { slot: true as const } : {}),
    ...(node.type === "frame" && node.repeat ? { repeat: structuredClone(node.repeat) } : {}),
    ...(node.layoutPositioning === "absolute" ? { layoutPositioning: "absolute" as const } : {}),
    ...(node.pinnedEdge ? { pinnedEdge: node.pinnedEdge } : {}),
    ...(customConstraint(node.widthConstraint) ? { widthConstraint: customConstraint(node.widthConstraint) } : {}),
    ...(customConstraint(node.heightConstraint) ? { heightConstraint: customConstraint(node.heightConstraint) } : {}),
    ...(geometry && !sameGeometry(geometry, node) ? { resolved: geometry } : {}),
  };
}

export function listElements(document: Document, includeImageSource = false, measure?: LayoutMeasure): ElementReference[] {
  const elements: ElementReference[] = [];
  const resolved = resolvedGeometries(document, measure);
  function visit(nodes: DocumentNode[], names: string[], parentId: string | null, page?: string) {
    for (const node of nodes) {
      const path = [...names, node.name];
      elements.push(elementReference(document, node, { path, parentId, page: page ?? topLevelPage(node) }, includeImageSource, resolved.get(node.id)));
      visit(childNodes(node), path, node.id, page ?? topLevelPage(node));
    }
  }
  visit(document.children, [], null);
  return elements;
}

function locateElement(nodes: DocumentNode[], id: string, names: string[] = [], parentId: string | null = null): { node: DocumentNode; place: ElementPlace } | undefined {
  for (const node of nodes) {
    const path = [...names, node.name];
    if (node.id === id) return { node, place: { path, parentId } };
    const found = locateElement(childNodes(node), id, path, node.id);
    if (found) return found;
  }
  return undefined;
}

export function createAgentApi(port: EditorPort) {
  function getElement(id: string): Result.Result<ElementReference & { palette: PaletteColor[] }, Error> {
    const document = port.getDocument();
    const located = locateElement(document.children, id);
    if (!located) return Result.fail(new Error(`要素が見つかりません: ${id}`));
    const geometry = port.resolveGeometry === false ? undefined : resolvedGeometries(document, port.measure).get(id);
    return Result.succeed({ ...elementReference(document, located.node, { ...located.place, page: pageOf(document, id) }, true, geometry), palette: paletteSnapshot(document) });
  }

  /** 編集の結果を文書へ反映する。編集が失敗したときと、今は編集できないときは反映しない。文書が変わらなければ、履歴に積まないよう反映を省く。 */
  function applyEdit<T extends Document | { document: Document }, R>(edited: Result.Result<T, Error>, respond: (value: T) => Result.Result<R, Error>): Result.Result<R, Error> {
    if (Result.isFailure(edited)) return edited;
    const editable = port.canEdit?.();
    if (editable && Result.isFailure(editable)) return editable;
    const next: Document = "document" in edited.value ? edited.value.document : edited.value;
    if (next !== port.getDocument()) port.apply(next);
    return respond(edited.value);
  }

  // 表示しているページ。まとめて実行の途中で消えていれば、先頭のページにする。
  function shownPage(): string {
    const pages = documentPages(port.getDocument());
    return (pages.find((page) => page.id === port.getPage?.()) ?? pages[0]).id;
  }

  /** ページの指定がなければ、最上位に足す要素を表示中のページに置く。 */
  function onShownPage<T extends { parentId?: string; page?: string }>(input: T): T {
    return input.parentId !== undefined || input.page !== undefined ? input : { ...input, page: shownPage() };
  }

  function applyPages(edited: Result.Result<Document, Error>) {
    return applyEdit(edited, (document) => Result.succeed({ pages: structuredClone(documentPages(document)) }));
  }

  function applyToElement(id: string, edited: Result.Result<Document, Error>): Result.Result<ElementReference, Error> {
    return applyEdit(edited, () => getElement(id));
  }

  function applyNewNode(edited: Result.Result<{ document: Document; node: DocumentNode }, Error>): Result.Result<ElementReference, Error> {
    return applyEdit(edited, ({ node }) => getElement(node.id));
  }

  function applyToComponent(componentId: string, edited: Result.Result<Document, Error>) {
    return applyEdit(edited, ({ components }) => Result.succeed(componentSnapshot(components.find((item) => item.id === componentId)!)));
  }

  function getSpacingToken(id: string): Result.Result<SpacingToken, Error> {
    const token = port.getDocument().spacing.find((item) => item.id === id);
    return token ? Result.succeed(token) : Result.fail(new Error(`余白値が見つかりません: ${id}`));
  }

  function applyToSpacingToken(id: string, edit: (document: Document) => Result.Result<Document, Error>): Result.Result<SpacingToken, Error> {
    const token = getSpacingToken(id);
    return Result.isFailure(token) ? token : applyEdit(edit(port.getDocument()), () => getSpacingToken(id));
  }

  function getPaletteColor(id: string): Result.Result<PaletteColor, Error> {
    const color = port.getDocument().palette.find((item) => item.id === id);
    return color ? Result.succeed(color) : Result.fail(new Error(`パレットの色が見つかりません: ${id}`));
  }

  function applyToPaletteColor(id: string, edit: (document: Document) => Result.Result<Document, Error>): Result.Result<PaletteColor, Error> {
    const color = getPaletteColor(id);
    return Result.isFailure(color) ? color : applyEdit(edit(port.getDocument()), () => getPaletteColor(id));
  }

  function applyThemes(edited: Result.Result<Document, Error>): Result.Result<{ themes: string[]; palette: PaletteColor[] }, Error> {
    return applyEdit(edited, (document) => Result.succeed({ themes: [...(document.themes ?? [])], palette: paletteSnapshot(document) }));
  }

  return {
    getState() {
      const document = port.getDocument();
      const elements = listElements(document, false, port.measure);
      const selected = elements.find((item) => item.id === port.getSelectedId()) ?? null;
      // 埋め込んだフォントのデータは大きいので、文書からは外して fonts にバイト数だけ返す。
      const { fonts, ...rest } = document;
      return Result.succeed({ document: structuredClone(rest), palette: paletteSnapshot(document), themes: [...(document.themes ?? [])],
        pages: structuredClone(documentPages(document)), shownPage: shownPage(),
        fonts: (fonts ?? []).map(fontReference), selected, elements });
    },
    getElement,
    select(id: string) {
      const element = getElement(id);
      if (Result.isFailure(element)) return element;
      if (!port.focus) return Result.fail(new Error("キャンバスを表示できません"));
      const focused = port.focus(id);
      return Result.isFailure(focused) ? focused : Result.succeed({ ...element.value, ...focused.value, unit: "px", absoluteOrigin: "document" as const });
    },
    listRevisions() {
      return Result.succeed({ revisions: listRevisions(port.getHistory()) });
    },
    getRevisionElement(revisionId: string, elementId: string) {
      const result = measureElementAtRevision(port.getHistory(), revisionId, elementId);
      return Result.isFailure(result) ? result : Result.succeed({ ...result.value, ...coordinates });
    },
    compareRevisions(fromRevisionId: string, toRevisionId: string, elementId: string) {
      const result = compareElementRevisions(port.getHistory(), fromRevisionId, toRevisionId, elementId);
      return Result.isFailure(result) ? result : Result.succeed({ ...result.value, ...coordinates });
    },
    measureElements(revisionId: string, firstId: string, secondId: string) {
      const result = measureRelativeAtRevision(port.getHistory(), revisionId, firstId, secondId);
      return Result.isFailure(result) ? result : Result.succeed({ ...result.value, ...coordinates });
    },
    checkLayout(frameId: string, ignoreIds?: string[]) {
      if (!port.measure) return Result.fail(new Error("文字を測れません"));
      return checkLayout(port.getDocument(), frameId, port.measure, ignoreIds);
    },
    add(input: AddNodeInput): Result.Result<ElementReference, Error> {
      return applyNewNode(addNode(port.getDocument(), onShownPage(input)));
    },
    importSvg(input: { icon: SvgIcon; name: string; x: number; y: number; parentId?: string }) {
      return applyNewNode(importSvgIcon(port.getDocument(), onShownPage(input)));
    },
    combineShapes(ids: string[], operation: ShapeOperation) {
      return applyNewNode(combineShapes(port.getDocument(), ids, operation));
    },
    reparent(id: string, options: Omit<ReparentOptions, "measure">) {
      return applyToElement(id, reparentNode(port.getDocument(), id, { ...options, measure: port.measure }));
    },
    reorder(id: string, direction: LayerDirection) {
      return applyToElement(id, reorderNode(port.getDocument(), id, direction));
    },
    rename(id: string, name: string): Result.Result<ElementReference, Error> {
      return applyToElement(id, renameNode(port.getDocument(), id, name));
    },
    move(id: string, x: number, y: number): Result.Result<ElementReference, Error> {
      return applyToElement(id, moveNode(port.getDocument(), id, x, y));
    },
    setGeometry(id: string, geometry: Geometry) {
      // 内容に合わせた解決後の値を基準にし、変えた向きだけを反映する（内容に合わせる向きは固定に切り替わる）。
      const shown = resolvedGeometries(port.getDocument(), port.measure).get(id);
      return applyToElement(id, setNodeGeometry(port.getDocument(), id, geometry, shown));
    },
    setRotation(id: string, rotation: number) {
      return applyToElement(id, setRotation(port.getDocument(), id, rotation));
    },
    setSkew(id: string, patch: SkewPatch) {
      return applyToElement(id, setSkew(port.getDocument(), id, patch));
    },
    setFlip(id: string, patch: FlipPatch) {
      return applyToElement(id, setFlip(port.getDocument(), id, patch));
    },
    setOpacity(id: string, opacity: number) {
      return applyToElement(id, setOpacity(port.getDocument(), id, opacity));
    },
    setShadows(id: string, shadows: Shadow[]) {
      return applyToElement(id, setShadows(port.getDocument(), id, shadows));
    },
    setBlendMode(id: string, mode: BlendMode | "normal") {
      return applyToElement(id, setBlendMode(port.getDocument(), id, mode));
    },
    setGrain(id: string, grain: Grain | null) {
      return applyToElement(id, setGrain(port.getDocument(), id, grain));
    },
    setBlur(id: string, blur: number) {
      return applyToElement(id, setBlur(port.getDocument(), id, blur));
    },
    setBackdropBlur(id: string, blur: number) {
      return applyToElement(id, setBackdropBlur(port.getDocument(), id, blur));
    },
    setLayoutPositioning(id: string, positioning: LayoutPositioning) {
      // 絶対位置にするときは、並びで決まっていた位置と大きさに置いて見た目を保つ。
      const shown = resolvedGeometries(port.getDocument(), port.measure).get(id);
      return applyToElement(id, setLayoutPositioning(port.getDocument(), id, positioning, shown));
    },
    setPinnedEdge(id: string, edge: PinnedEdge | null) {
      return applyToElement(id, setPinnedEdge(port.getDocument(), id, edge));
    },
    setVisible(id: string, visible: boolean) {
      return applyToElement(id, setVisible(port.getDocument(), id, visible));
    },
    setInteractions(id: string, patch: InteractionsPatch) {
      return applyToElement(id, setInteractions(port.getDocument(), id, patch));
    },
    setAnnotation(id: string, annotation: string | null) {
      return applyToElement(id, setAnnotation(port.getDocument(), id, annotation));
    },
    searchIcons(query: string, library: IconLibrary = DEFAULT_ICON_LIBRARY, limit = 50) {
      const icons = searchIcons(library, query, limit);
      return Result.succeed({ library, version: iconLibraryVersion(library), icons });
    },
    setNote(id: string, patch: NotePatch) {
      return applyToElement(id, setNote(port.getDocument(), id, patch));
    },
    setIcon(id: string, patch: IconPatch) {
      return applyToElement(id, setIcon(port.getDocument(), id, patch));
    },
    setMask(id: string, isMask: boolean) {
      return applyToElement(id, setMask(port.getDocument(), id, isMask));
    },
    setShapeStyle(id: string, style: Partial<RectangleStyle>) {
      return applyToElement(id, setNodeStyle(port.getDocument(), id, style));
    },
    setPath(id: string, path: { commands?: VectorPathCommand[]; fillRule?: PathFillRule }) {
      return applyToElement(id, setPath(port.getDocument(), id, path));
    },
    setFrameStyle(id: string, style: Partial<FrameStyle>) {
      return applyToElement(id, setFrameStyle(port.getDocument(), id, style));
    },
    setSizeConstraint(id: string, axis: SizeAxis, patch: { mode?: SizeConstraint["mode"]; min?: number | null; max?: number | null }) {
      // null は最小・最大を外す指定。固定へ切り替えるときは、解決後の大きさを格納値にして見た目を保つ。
      const converted = Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value === null ? undefined : value]));
      const shown = resolvedGeometries(port.getDocument(), port.measure).get(id);
      return applyToElement(id, setNodeSizeConstraint(port.getDocument(), id, axis, converted, shown));
    },
    setFrameLayout(id: string, patch: FrameLayoutPatch) {
      return applyToElement(id, setFrameLayout(port.getDocument(), id, patch));
    },
    addSpacingToken(name: string, value: number) {
      return applyEdit(addSpacingToken(port.getDocument(), name, value), ({ token }) => Result.succeed(token));
    },
    renameSpacingToken(id: string, name: string) {
      return applyToSpacingToken(id, (document) => renameSpacingToken(document, id, name));
    },
    setSpacingToken(id: string, value: number) {
      return applyToSpacingToken(id, (document) => setSpacingToken(document, id, value));
    },
    removeSpacingToken(id: string) {
      const original = getSpacingToken(id);
      if (Result.isFailure(original)) return original;
      return applyEdit(removeSpacingToken(port.getDocument(), id), () => Result.succeed({ ...original.value, deleted: true }));
    },
    listVariables() {
      return Result.succeed({ variables: structuredClone(port.getDocument().variables ?? []) });
    },
    addVariable(input: AddVariableInput) {
      return applyEdit(addVariable(port.getDocument(), input), ({ variable }) => Result.succeed(variable));
    },
    // 名前・値（既定のテーマ）・テーマごとの値（null で外す）・書体・太さを、指定した順にまとめて変える。どれかが失敗したら何も変えない。
    updateVariable(id: string, { name, value, themes = {}, family, weight }: { name?: string; value?: number; themes?: Record<string, number | null>; family?: string; weight?: number }) {
      let current = port.getDocument();
      const steps: ((document: Document) => Result.Result<Document, Error>)[] = [
        ...(name === undefined ? [] : [(document: Document) => renameVariable(document, id, name)]),
        ...(value === undefined ? [] : [(document: Document) => setNumberVariable(document, id, value)]),
        ...Object.entries(themes).map(([theme, themeValue]) => (document: Document) => setNumberVariableTheme(document, id, theme, themeValue)),
        ...(family === undefined && weight === undefined ? [] : [(document: Document) => setFontVariable(document, id, { family, weight })]),
      ];
      for (const step of steps) {
        const next = step(current);
        if (Result.isFailure(next)) return next;
        current = next.value;
      }
      return applyEdit(Result.succeed(current), ({ variables }) => Result.succeed(structuredClone((variables ?? []).find((item) => item.id === id)!)));
    },
    removeVariable(id: string) {
      return applyEdit(removeVariable(port.getDocument(), id), () => Result.succeed({ id }));
    },
    bindVariable(id: string, target: VariableTarget, variableId: string | null) {
      return applyToElement(id, bindVariable(port.getDocument(), id, target, variableId));
    },
    listTextStyles() {
      return Result.succeed({ textStyles: structuredClone(port.getDocument().textStyles ?? []) });
    },
    addTextStyle(input: SharedTextStylePatch) {
      return applyEdit(addTextStyle(port.getDocument(), input), ({ textStyle }) => Result.succeed(textStyle));
    },
    updateTextStyle(id: string, patch: SharedTextStylePatch) {
      return applyEdit(updateTextStyle(port.getDocument(), id, patch), ({ textStyles }) => Result.succeed(structuredClone((textStyles ?? []).find((item) => item.id === id)!)));
    },
    removeTextStyle(id: string) {
      return applyEdit(removeTextStyle(port.getDocument(), id), () => Result.succeed({ id }));
    },
    applyTextStyle(id: string, textStyleId: string | null) {
      return applyToElement(id, applyTextStyle(port.getDocument(), id, textStyleId));
    },
    listPages() {
      return Result.succeed({ pages: structuredClone(documentPages(port.getDocument())), shownPage: shownPage() });
    },
    addPage(name?: string) {
      return applyEdit(addPage(port.getDocument(), name), ({ page }) => Result.succeed(page));
    },
    renamePage(id: string, name: string) {
      return applyPages(renamePage(port.getDocument(), id, name));
    },
    movePage(id: string, index: number) {
      return applyPages(movePage(port.getDocument(), id, index));
    },
    removePage(id: string) {
      return applyPages(removePage(port.getDocument(), id));
    },
    listThemes() {
      return Result.succeed({ themes: [...(port.getDocument().themes ?? [])] });
    },
    setThemes(themes: string[]) {
      return applyThemes(setThemes(port.getDocument(), themes));
    },
    renameTheme(from: string, to: string) {
      return applyThemes(renameTheme(port.getDocument(), from, to));
    },
    setPaletteThemeColor(id: string, theme: string, color: string | null) {
      return applyEdit(setPaletteThemeColor(port.getDocument(), id, theme, color), (document) => Result.succeed(document.palette.find((item) => item.id === id)!));
    },
    setFrameTheme(id: string, theme: string | null) {
      return applyToElement(id, setFrameTheme(port.getDocument(), id, theme));
    },
    listFonts() {
      return Result.succeed({ builtin: [...TEXT_FONT_FAMILIES], fonts: (port.getDocument().fonts ?? []).map(fontReference) });
    },
    subsetFont(id: string, subset: FontSubsetter) {
      const before = port.getDocument().fonts?.find((item) => item.id === id);
      return applyEdit(subsetFont(port.getDocument(), id, subset), ({ font }) => Result.succeed({ ...fontReference(font), previousId: id, previousBytes: before ? fontByteLength(before.source) : 0 }));
    },
    addFont(source: string) {
      return applyEdit(addFont(port.getDocument(), source), ({ font }) => Result.succeed(fontReference(font)));
    },
    removeFont(id: string) {
      const font = port.getDocument().fonts?.find((item) => item.id === id);
      if (!font) return Result.fail(new Error(`フォントが見つかりません: ${id}`));
      return applyEdit(removeFont(port.getDocument(), id), () => Result.succeed({ ...fontReference(font), deleted: true }));
    },
    listPalette() {
      return Result.succeed(paletteSnapshot(port.getDocument()));
    },
    addPaletteColor(input: { name: string; color: string }) {
      return applyEdit(addPaletteColor(port.getDocument(), input), ({ color }) => Result.succeed(color));
    },
    renamePaletteColor(id: string, name: string) {
      return applyToPaletteColor(id, (document) => renamePaletteColor(document, id, name));
    },
    setPaletteColor(id: string, color: string) {
      return applyToPaletteColor(id, (document) => setPaletteColor(document, id, color));
    },
    removePaletteColor(id: string) {
      const original = getPaletteColor(id);
      if (Result.isFailure(original)) return original;
      return applyEdit(removePaletteColor(port.getDocument(), id), () => Result.succeed({ ...original.value, deleted: true }));
    },
    duplicatePaletteColor(id: string) {
      return applyEdit(duplicatePaletteColor(port.getDocument(), id), ({ color }) => Result.succeed(color));
    },
    setBorder(id: string, border: Border) {
      return applyToElement(id, setBorder(port.getDocument(), id, border));
    },
    setImageStyle(id: string, style: ImageStylePatch) {
      return applyToElement(id, setImageStyle(port.getDocument(), id, style));
    },
    setImageFilters(id: string, filters: Partial<ImageFilters>) {
      return applyToElement(id, setImageFilters(port.getDocument(), id, filters));
    },
    setTextStyle(id: string, style: TextStylePatch) {
      return applyToElement(id, setTextStyle(port.getDocument(), id, style));
    },
    setTextMarks(id: string, marks: TextMark[]) {
      return applyToElement(id, setTextMarks(port.getDocument(), id, marks));
    },
    delete(id: string) {
      const element = getElement(id);
      if (Result.isFailure(element)) return element;
      return applyEdit(deleteNode(port.getDocument(), id), () => Result.succeed({ ...element.value, deleted: true }));
    },
    duplicate(id: string) {
      return applyNewNode(duplicateNode(port.getDocument(), id));
    },
    setTextContent(id: string, content: string): Result.Result<ElementReference, Error> {
      return applyToElement(id, setTextContent(port.getDocument(), id, content));
    },
    listComponents() {
      return Result.succeed({ components: port.getDocument().components.map(componentSnapshot) });
    },
    createComponent(sourceId: string, name: string) {
      return applyEdit(createComponent(port.getDocument(), { sourceId, name }), ({ component }) => Result.succeed({ id: component.id, name: component.name }));
    },
    renameComponent(id: string, name: string) {
      return applyEdit(renameComponent(port.getDocument(), id, name), () => Result.succeed({ id, name }));
    },
    removeComponent(id: string) {
      return applyEdit(removeComponent(port.getDocument(), id), () => Result.succeed({ id, deleted: true }));
    },
    duplicateComponent(id: string) {
      return applyEdit(duplicateComponent(port.getDocument(), id), ({ component }) => Result.succeed({ id: component.id, name: component.name }));
    },
    addInstance(input: CreateInstanceInput) {
      return applyNewNode(createInstance(port.getDocument(), onShownPage(input)));
    },
    setInstanceOverride(id: string, childId: string, patch: InstanceOverridePatch) {
      return applyToElement(id, setInstanceOverride(port.getDocument(), id, childId, patch, overrideValueIssues));
    },
    resetInstanceOverride(id: string, childId: string, paths?: string[]) {
      return applyToElement(id, resetInstanceOverride(port.getDocument(), id, childId, overrideValueIssues, paths));
    },
    setRepeat(id: string, repeat: Repeat | null) {
      return applyToElement(id, setRepeat(port.getDocument(), id, repeat, overrideValueIssues));
    },
    expandRepeat(id: string) {
      return applyToElement(id, expandRepeat(port.getDocument(), id));
    },
    setComponentSlot(componentId: string, nodeId: string, slot: boolean) {
      return applyEdit(setComponentSlot(port.getDocument(), componentId, nodeId, slot), ({ components }) => {
        const component = components.find((item) => item.id === componentId)!;
        return Result.succeed({ id: component.id, name: component.name, node: structuredClone(component.node) });
      });
    },
    addComponentProperty(componentId: string, name: string, values: string[]) {
      return applyToComponent(componentId, addComponentProperty(port.getDocument(), componentId, name, values));
    },
    updateComponentProperty(componentId: string, name: string, patch: { name?: string; values?: string[]; renames?: Record<string, string> }) {
      return applyToComponent(componentId, updateComponentProperty(port.getDocument(), componentId, name, patch));
    },
    removeComponentProperty(componentId: string, name: string) {
      return applyToComponent(componentId, removeComponentProperty(port.getDocument(), componentId, name));
    },
    addComponentVariant(componentId: string, values: Record<string, string>) {
      return applyToComponent(componentId, addComponentVariant(port.getDocument(), componentId, values));
    },
    removeComponentVariant(componentId: string, values: Record<string, string>) {
      return applyToComponent(componentId, removeComponentVariant(port.getDocument(), componentId, values));
    },
    setComponentVariantOverride(componentId: string, values: Record<string, string>, childId: string, patch: InstanceOverridePatch) {
      return applyToComponent(componentId, setComponentVariantOverride(port.getDocument(), componentId, values, childId, patch, overrideValueIssues));
    },
    resetComponentVariantOverride(componentId: string, values: Record<string, string>, childId: string, paths?: string[]) {
      return applyToComponent(componentId, resetComponentVariantOverride(port.getDocument(), componentId, values, childId, overrideValueIssues, paths));
    },
    setInstanceVariant(id: string, values: Record<string, string>) {
      return applyToElement(id, setInstanceVariant(port.getDocument(), id, values));
    },
    fillSlot(id: string, slotId: string, nodeIds: string[]) {
      return applyToElement(id, fillSlot(port.getDocument(), id, slotId, nodeIds));
    },
    resetSlot(id: string, slotId: string) {
      return applyToElement(id, resetSlot(port.getDocument(), id, slotId));
    },
    detachInstance(id: string) {
      return applyNewNode(detachInstance(port.getDocument(), id));
    },
    /**
     * 操作を順に作業用の文書へ当て、全部成功したときだけ一度に反映する（Undo の1回でまとめて戻る）。
     * 途中で失敗したら何も反映せず、何番目のどの操作で失敗したかを返す。
     */
    batch(operations: readonly BatchOperation[], dispatch: Dispatch): Result.Result<{ results: unknown[]; changed: boolean }, Error> {
      const original = port.getDocument();
      let working = original;
      const scratch = createAgentApi({
        getDocument: () => working, getHistory: () => port.getHistory(), getSelectedId: () => port.getSelectedId(), getPage: port.getPage && shownPage,
        apply: (next) => { working = next; }, measure: port.measure, resolveGeometry: false,
      });
      const results: unknown[] = [];
      for (const [index, operation] of operations.entries()) {
        const label = `${index} 番目の操作（${operation.method}）`;
        if ((BATCH_EXCLUDED_METHODS as readonly string[]).includes(operation.method)) return Result.fail(new Error(`${label}はまとめて実行できません`));
        const args = resolveBatchReferences(operation.args ?? {}, results);
        if (Result.isFailure(args)) return Result.fail(new Error(`${label}で失敗しました: ${args.error.message}`));
        const response = dispatch(scratch, operation.method, args.value);
        if (!response.ok) return Result.fail(new Error(`${label}で失敗しました: ${response.error}`));
        results.push(response.data);
      }
      // 読むだけの操作は、編集できないときでも応答する。
      if (working === original) return Result.succeed({ results, changed: false });
      return applyEdit(Result.succeed(working), () => Result.succeed({ results, changed: true }));
    },
  };
}

export type AgentApi = ReturnType<typeof createAgentApi>;
