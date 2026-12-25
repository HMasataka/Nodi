import { FILE_METHODS } from "@/agent/contracts.ts";
import { overrideValueIssues } from "@/persistence/format.ts";
import { Result } from "@praha/byethrow";

import { childNodes } from "@/document/childGroups.ts";
import { compactPadding } from "@/document/padding.ts";
import { importSvgIcon } from "@/document/commands/svgImport.ts";
import { resolveDocumentInstances } from "@/document/instances.ts";
import type { SvgIcon } from "@/document/svgPath.ts";
import { addComponentProperty, addComponentVariant, addFont, addNode, type AddNodeInput, addPaletteColor, addSpacingToken, addVariable, type AddVariableInput, bindVariable, createComponent, createInstance, type CreateInstanceInput, deleteNode, detachInstance, duplicateComponent, duplicateNode, duplicatePaletteColor, fillSlot, type FlipPatch, type FrameLayoutPatch, type IconPatch, type InstanceOverridePatch, type LayerDirection, type LayoutPositioning, moveNode, type NotePatch, removeComponent, removeComponentProperty, removeComponentVariant, removeFont, removePaletteColor, removeSpacingToken, removeVariable, renameComponent, renameNode, renamePaletteColor, renameSpacingToken, renameTheme, renameVariable, reorderNode, reparentNode, type ReparentOptions, resetComponentVariantOverride, resetInstanceOverride, resetSlot, setAnnotation, setBlur, setBorder, setComponentSlot, setComponentVariantOverride, setFlip, setFontVariable, setFrameLayout, setFrameStyle, setFrameTheme, setIcon, setImageFilters, setImageStyle, setInstanceOverride, setInstanceVariant, setLayoutPositioning, setMask, setNodeGeometry, setNodeSizeConstraint, setNodeStyle, setNote, setNumberVariable, setNumberVariableTheme, setOpacity, setPaletteColor, setPaletteThemeColor, setPath, setRotation, setShadows, setSpacingToken, setTextContent, setTextMarks, setTextStyle, setThemes, setVisible, type SizeAxis, updateComponentProperty } from "@/document/commands/index.ts";
import { type Border, type ComponentDefinition, type Document, type DocumentNode, type EmbeddedFont, type FrameStyle, type Geometry, type IconLibrary, type ImageFilters, type ImageStylePatch, type InstanceNode, type InstanceOverride, type NoteNode, type Padding, type PaletteColor, type PathFillRule, type RectangleStyle, type Shadow, type SizeConstraint, TEXT_FONT_FAMILIES, type TextMark, type TextStyle, type VariableRefs, type VariableTarget, type VectorPathCommand } from "@/document/types.ts";
import { compareElementRevisions, measureElementAtRevision, measureRelativeAtRevision } from "@/document/measure.ts";
import { type DocumentHistory, listRevisions } from "@/document/history.ts";
import { iconLibraryVersion, searchIcons } from "@/document/iconLibrary.ts";
import { type LayoutMeasure, resolveDocumentLayout } from "@/document/layout.ts";
import { resolvedGap, resolvedPadding } from "@/document/spacing.ts";

export interface ElementReference {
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
  /** 左右・上下に裏返しているときだけ true で入る。 */
  flipX?: true;
  flipY?: true;
  /** 要素自身に付けた注記。付けているときだけ入る。 */
  annotation?: string;
  visible: boolean;
  opacity: number;
  shadows: Shadow[];
  blur: number;
  isMask?: boolean;
  content?: string;
  /** 属性ごとに参照している変数の ID。 */
  variableRefs?: VariableRefs;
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
  theme?: string;
  source?: string;
  componentRef?: string;
  overrides?: Record<string, InstanceOverridePatch>;
  /** slot に差し替えた中身の、直下の要素の ID。中身の要素は要素一覧にも並び、parentId はこのインスタンス。 */
  slots?: Record<string, string[]>;
  /** インスタンスが選んだ組み合わせ。 */
  variant?: Record<string, string>;
  slot?: true;
  /** 自動レイアウトの中で並びから外して絶対位置に置くとき "absolute"。 */
  layoutPositioning?: "absolute";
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

/** まとめて実行に入れられない操作。画面の表示を動かすもの、画面を撮るもの、ファイルを読み書きするもの、入れ子のまとめて実行。 */
export const BATCH_EXCLUDED_METHODS = ["batch", "select_element", "capture_canvas", "add_font", "add_image", ...FILE_METHODS] as const;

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
  const base64 = font.source.slice(font.source.indexOf(",") + 1);
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return { id: font.id, family: font.family, style: font.style, weight: [font.weight[0], font.weight[1]], bytes: base64.length / 4 * 3 - padding };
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

export function listElements(document: Document, includeImageSource = false, measure?: LayoutMeasure, withResolved = true): ElementReference[] {
  const elements: ElementReference[] = [];
  const resolved = withResolved ? resolvedGeometries(document, measure) : new Map<string, Geometry>();
  function visit(nodes: DocumentNode[], names: string[], parentId: string | null) {
    for (const node of nodes) {
      const path = [...names, node.name];
      elements.push({
        id: node.id, name: node.name, path: path.join(" › "), parentId, type: node.type,
        x: node.x, y: node.y, width: node.width, height: node.height, rotation: node.rotation,
        ...(node.flipX ? { flipX: true as const } : {}), ...(node.flipY ? { flipY: true as const } : {}),
        ...(node.annotation !== undefined ? { annotation: node.annotation } : {}),
        visible: node.visible, opacity: node.opacity,
        shadows: node.shadows.map((shadow) => ({ ...shadow })),
        blur: node.blur,
        ...(node.variableRefs && Object.keys(node.variableRefs).length > 0 ? { variableRefs: { ...node.variableRefs } } : {}),
        ...(node.type === "rectangle" || node.type === "ellipse" ? { isMask: node.isMask } : {}),
        ...(node.type === "instance" || node.type === "note" ? {} : { style: structuredClone(node.style) }),
        ...(node.type === "note" ? { content: node.content, exportable: node.exportable } : {}),
        ...(node.type === "rectangle" || node.type === "frame" ? { border: structuredClone(node.style.border) } : {}),
        ...(node.type === "text" ? { content: node.content,
          ...(node.marks ? { marks: node.marks.map((mark) => ({ ...mark })) } : {}) } : {}),
        ...(node.type === "path" ? { commands: structuredClone(node.commands), fillRule: node.fillRule } : {}),
        ...(node.type === "icon" ? { library: node.library, icon: node.icon } : {}),
        ...(node.type === "frame" ? { clipContent: node.clipContent, layoutMode: node.layoutMode,
          padding: compactPadding(resolvedPadding(document, node)), gap: resolvedGap(document, node),
          ...(node.paddingRef ? { paddingRef: node.paddingRef } : {}), ...(node.gapRef ? { gapRef: node.gapRef } : {}),
          ...(node.theme === undefined ? {} : { theme: node.theme }) } : {}),
        ...(node.type === "image" && includeImageSource ? { source: node.source } : {}),
        ...(node.type === "instance" ? { componentRef: node.componentRef, overrides: overridesSnapshot(node.overrides),
          ...(node.variant ? { variant: { ...node.variant } } : {}),
          ...(node.slots ? { slots: Object.fromEntries(Object.entries(node.slots).map(([key, nodes]) => [key, nodes.map((child) => child.id)])) } : {}) } : {}),
        ...(node.type === "frame" && node.slot ? { slot: true as const } : {}),
        ...(node.layoutPositioning === "absolute" ? { layoutPositioning: "absolute" as const } : {}),
        ...(customConstraint(node.widthConstraint) ? { widthConstraint: customConstraint(node.widthConstraint) } : {}),
        ...(customConstraint(node.heightConstraint) ? { heightConstraint: customConstraint(node.heightConstraint) } : {}),
        ...(() => {
          const geometry = resolved.get(node.id);
          return geometry && (geometry.x !== node.x || geometry.y !== node.y || geometry.width !== node.width || geometry.height !== node.height) ? { resolved: geometry } : {};
        })(),
      });
      visit(childNodes(node), path, node.id);
    }
  }
  visit(document.children, [], null);
  return elements;
}

export function createAgentApi(port: EditorPort) {
  function getElement(id: string): Result.Result<ElementReference & { palette: PaletteColor[] }, Error> {
    const element = listElements(port.getDocument(), true, port.measure, port.resolveGeometry ?? true).find((item) => item.id === id);
    return element ? Result.succeed({ ...element, palette: paletteSnapshot(port.getDocument()) }) : Result.fail(new Error(`要素が見つかりません: ${id}`));
  }

  function applyToElement(id: string, result: Result.Result<Document, Error>): Result.Result<ElementReference, Error> {
    if (Result.isFailure(result)) return result;
    const editable = port.canEdit?.();
    if (editable && Result.isFailure(editable)) return editable;
    if (result.value !== port.getDocument()) port.apply(result.value);
    return getElement(id);
  }

  function applyToComponent(componentId: string, result: Result.Result<Document, Error>) {
    if (Result.isFailure(result)) return result;
    const editable = port.canEdit?.();
    if (editable && Result.isFailure(editable)) return editable;
    if (result.value !== port.getDocument()) port.apply(result.value);
    return Result.succeed(componentSnapshot(result.value.components.find((item) => item.id === componentId)!));
  }

  function applyThemes(result: Result.Result<Document, Error>): Result.Result<{ themes: string[]; palette: PaletteColor[] }, Error> {
    if (Result.isFailure(result)) return result;
    const editable = port.canEdit?.();
    if (editable && Result.isFailure(editable)) return editable;
    if (result.value !== port.getDocument()) port.apply(result.value);
    return Result.succeed({ themes: [...(result.value.themes ?? [])], palette: paletteSnapshot(result.value) });
  }

  function applyNewNode(result: Result.Result<{ document: Document; node: DocumentNode }, Error>): Result.Result<ElementReference, Error> {
    if (Result.isFailure(result)) return result;
    const editable = port.canEdit?.();
    if (editable && Result.isFailure(editable)) return editable;
    port.apply(result.value.document);
    return getElement(result.value.node.id);
  }

  return {
    getState() {
      const document = port.getDocument();
      const elements = listElements(document, false, port.measure);
      const selected = elements.find((item) => item.id === port.getSelectedId()) ?? null;
      // 埋め込んだフォントのデータは大きいので、文書からは外して fonts にバイト数だけ返す。
      const { fonts, ...rest } = document;
      return Result.succeed({ document: structuredClone(rest), palette: paletteSnapshot(document), themes: [...(document.themes ?? [])],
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
    add(input: AddNodeInput): Result.Result<ElementReference, Error> {
      return applyNewNode(addNode(port.getDocument(), input));
    },
    importSvg(input: { icon: SvgIcon; name: string; x: number; y: number; parentId?: string }) {
      return applyNewNode(importSvgIcon(port.getDocument(), input));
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
    setFlip(id: string, patch: FlipPatch) {
      return applyToElement(id, setFlip(port.getDocument(), id, patch));
    },
    setOpacity(id: string, opacity: number) {
      return applyToElement(id, setOpacity(port.getDocument(), id, opacity));
    },
    setShadows(id: string, shadows: Shadow[]) {
      return applyToElement(id, setShadows(port.getDocument(), id, shadows));
    },
    setBlur(id: string, blur: number) {
      return applyToElement(id, setBlur(port.getDocument(), id, blur));
    },
    setLayoutPositioning(id: string, positioning: LayoutPositioning) {
      // 絶対位置にするときは、並びで決まっていた位置と大きさに置いて見た目を保つ。
      const shown = resolvedGeometries(port.getDocument(), port.measure).get(id);
      return applyToElement(id, setLayoutPositioning(port.getDocument(), id, positioning, shown));
    },
    setVisible(id: string, visible: boolean) {
      return applyToElement(id, setVisible(port.getDocument(), id, visible));
    },
    setAnnotation(id: string, annotation: string | null) {
      return applyToElement(id, setAnnotation(port.getDocument(), id, annotation));
    },
    searchIcons(query: string, library: IconLibrary = "lucide", limit = 50) {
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
      const result = addSpacingToken(port.getDocument(), name, value);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      port.apply(result.value.document);
      return Result.succeed(result.value.token);
    },
    changeSpacingToken(id: string, patch: { name?: string; value?: number; remove?: boolean }) {
      const original = port.getDocument().spacing.find((token) => token.id === id);
      if (!original) return Result.fail(new Error(`余白値が見つかりません: ${id}`));
      const result = patch.remove ? removeSpacingToken(port.getDocument(), id)
        : patch.name !== undefined ? renameSpacingToken(port.getDocument(), id, patch.name)
          : setSpacingToken(port.getDocument(), id, patch.value!);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      if (result.value !== port.getDocument()) port.apply(result.value);
      return Result.succeed(patch.remove ? { ...original, deleted: true } : result.value.spacing.find((token) => token.id === id)!);
    },
    listVariables() {
      return Result.succeed({ variables: structuredClone(port.getDocument().variables ?? []) });
    },
    addVariable(input: AddVariableInput) {
      const result = addVariable(port.getDocument(), input);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      port.apply(result.value.document);
      return Result.succeed(result.value.variable);
    },
    // 名前・値（既定のテーマ）・テーマごとの値（null で外す）・書体・太さを、指定した順にまとめて変える。どれかが失敗したら何も変えない。
    updateVariable(id: string, patch: { name?: string; value?: number; themes?: Record<string, number | null>; family?: string; weight?: number }) {
      let current = port.getDocument();
      const steps: ((document: Document) => Result.Result<Document, Error>)[] = [
        ...(patch.name === undefined ? [] : [(document: Document) => renameVariable(document, id, patch.name!)]),
        ...(patch.value === undefined ? [] : [(document: Document) => setNumberVariable(document, id, patch.value!)]),
        ...Object.entries(patch.themes ?? {}).map(([theme, value]) => (document: Document) => setNumberVariableTheme(document, id, theme, value)),
        ...(patch.family === undefined && patch.weight === undefined ? [] : [(document: Document) => setFontVariable(document, id, { family: patch.family, weight: patch.weight })]),
      ];
      for (const step of steps) {
        const next = step(current);
        if (Result.isFailure(next)) return next;
        current = next.value;
      }
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      if (current !== port.getDocument()) port.apply(current);
      return Result.succeed(structuredClone((current.variables ?? []).find((item) => item.id === id)!));
    },
    removeVariable(id: string) {
      const result = removeVariable(port.getDocument(), id);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      port.apply(result.value);
      return Result.succeed({ id });
    },
    bindVariable(id: string, target: VariableTarget, variableId: string | null) {
      return applyToElement(id, bindVariable(port.getDocument(), id, target, variableId));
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
      const result = setPaletteThemeColor(port.getDocument(), id, theme, color);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      if (result.value !== port.getDocument()) port.apply(result.value);
      return Result.succeed(result.value.palette.find((item) => item.id === id)!);
    },
    setFrameTheme(id: string, theme: string | null) {
      return applyToElement(id, setFrameTheme(port.getDocument(), id, theme));
    },
    listFonts() {
      return Result.succeed({ builtin: [...TEXT_FONT_FAMILIES], fonts: (port.getDocument().fonts ?? []).map(fontReference) });
    },
    addFont(source: string) {
      const result = addFont(port.getDocument(), source);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      port.apply(result.value.document);
      return Result.succeed(fontReference(result.value.font));
    },
    removeFont(id: string) {
      const font = port.getDocument().fonts?.find((item) => item.id === id);
      const result = removeFont(port.getDocument(), id);
      if (Result.isFailure(result) || !font) return Result.isFailure(result) ? result : Result.fail(new Error(`フォントが見つかりません: ${id}`));
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      port.apply(result.value);
      return Result.succeed({ ...fontReference(font), deleted: true });
    },
    listPalette() {
      return Result.succeed(paletteSnapshot(port.getDocument()));
    },
    addPaletteColor(input: { name: string; color: string }) {
      const result = addPaletteColor(port.getDocument(), input);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      port.apply(result.value.document);
      return Result.succeed(result.value.color);
    },
    changePaletteColor(id: string, patch: { name?: string; color?: string; remove?: boolean; duplicate?: boolean }) {
      const original = port.getDocument().palette.find((color) => color.id === id);
      if (!original) return Result.fail(new Error(`パレットの色が見つかりません: ${id}`));
      if (patch.duplicate) {
        const result = duplicatePaletteColor(port.getDocument(), id);
        if (Result.isFailure(result)) return result;
        const editable = port.canEdit?.();
        if (editable && Result.isFailure(editable)) return editable;
        port.apply(result.value.document);
        return Result.succeed(result.value.color);
      }
      const result = patch.remove ? removePaletteColor(port.getDocument(), id)
        : patch.name !== undefined ? renamePaletteColor(port.getDocument(), id, patch.name)
          : setPaletteColor(port.getDocument(), id, patch.color!);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      if (result.value !== port.getDocument()) port.apply(result.value);
      return Result.succeed(patch.remove ? { ...original, deleted: true } : result.value.palette.find((color) => color.id === id)!);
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
    setTextStyle(id: string, style: Partial<TextStyle>) {
      return applyToElement(id, setTextStyle(port.getDocument(), id, style));
    },
    setTextMarks(id: string, marks: TextMark[]) {
      return applyToElement(id, setTextMarks(port.getDocument(), id, marks));
    },
    delete(id: string) {
      const element = getElement(id);
      if (Result.isFailure(element)) return element;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      const removed = deleteNode(port.getDocument(), id);
      if (Result.isFailure(removed)) return removed;
      port.apply(removed.value);
      return Result.succeed({ ...element.value, deleted: true });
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
      const result = createComponent(port.getDocument(), { sourceId, name });
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      port.apply(result.value.document);
      return Result.succeed({ id: result.value.component.id, name: result.value.component.name });
    },
    renameComponent(id: string, name: string) {
      const result = renameComponent(port.getDocument(), id, name);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      if (result.value !== port.getDocument()) port.apply(result.value);
      return Result.succeed({ id, name });
    },
    removeComponent(id: string) {
      const result = removeComponent(port.getDocument(), id);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      port.apply(result.value);
      return Result.succeed({ id, deleted: true });
    },
    duplicateComponent(id: string) {
      const result = duplicateComponent(port.getDocument(), id);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      port.apply(result.value.document);
      return Result.succeed({ id: result.value.component.id, name: result.value.component.name });
    },
    addInstance(input: CreateInstanceInput) {
      return applyNewNode(createInstance(port.getDocument(), input));
    },
    setInstanceOverride(id: string, childId: string, patch: InstanceOverridePatch) {
      return applyToElement(id, setInstanceOverride(port.getDocument(), id, childId, patch, overrideValueIssues));
    },
    resetInstanceOverride(id: string, childId: string, paths?: string[]) {
      return applyToElement(id, resetInstanceOverride(port.getDocument(), id, childId, overrideValueIssues, paths));
    },
    setComponentSlot(componentId: string, nodeId: string, slot: boolean) {
      const result = setComponentSlot(port.getDocument(), componentId, nodeId, slot);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      if (result.value !== port.getDocument()) port.apply(result.value);
      const component = result.value.components.find((item) => item.id === componentId)!;
      return Result.succeed({ id: component.id, name: component.name, node: structuredClone(component.node) });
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
      const result = detachInstance(port.getDocument(), id);
      if (Result.isFailure(result)) return result;
      const editable = port.canEdit?.();
      if (editable && Result.isFailure(editable)) return editable;
      port.apply(result.value.document);
      return getElement(result.value.node.id);
    },
    /**
     * 操作を順に作業用の文書へ当て、全部成功したときだけ一度に反映する（Undo の1回でまとめて戻る）。
     * 途中で失敗したら何も反映せず、何番目のどの操作で失敗したかを返す。
     */
    batch(operations: readonly BatchOperation[], dispatch: Dispatch): Result.Result<{ results: unknown[]; changed: boolean }, Error> {
      const original = port.getDocument();
      let working = original;
      const scratch = createAgentApi({
        getDocument: () => working, getHistory: () => port.getHistory(), getSelectedId: () => port.getSelectedId(),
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
      const changed = working !== original;
      if (changed) {
        const editable = port.canEdit?.();
        if (editable && Result.isFailure(editable)) return editable;
        port.apply(working);
      }
      return Result.succeed({ results, changed });
    },
  };
}

export type AgentApi = ReturnType<typeof createAgentApi>;
