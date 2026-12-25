import { overrideValueIssues } from "@/persistence/format.ts";
import { Result } from "@praha/byethrow";
import { useRef, useState } from "react";

import { absoluteGeometry } from "@/document/geometry.ts";
import { countRenderedTextLines } from "@/pages/editor/textIconMeasurement.ts";
import { documentFiles } from "@/ipc/documentFiles";
import { exportableNotes } from "@/document/notes.ts";
import { measureNode } from "@/rendering/measure.ts";
import { openDocumentFile } from "@/persistence/documentFile.ts";
import { pngFiles } from "@/ipc/pngFiles";
import { renderFramePng } from "@/export/framePng";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { resolveDocumentLayout } from "@/document/layout.ts";
import { savePng } from "@/export/savePng";
import type { useEditorDocument } from "@/pages/editor/hooks/useEditorDocument";
import { useElementCreation } from "@/pages/editor/hooks/useElementCreation";
import { addAnimation, addComponentProperty, addComponentVariant, addFont, addKeyframe, addPaletteColor, addSpacingToken, addTheme, addVariable, type Alignment, alignNodes, alignTextIcon, type AnimationTimingPatch, bindVariable, createComponent, createInstance, deleteNode, deleteNodes, detachInstance, distributeNodes, duplicateComponent, duplicateNode, duplicatePaletteColor, duplicateVariable, editComponentVariantOverride, editInstanceOverride, fillSlot, type FrameLayoutPatch, type IconPatch, importPalette, type KeyframePatch, type LayerDirection, type LayoutPositioning, moveNodes, type NotePatch, removeAnimation, removeComponent, removeComponentProperty, removeComponentVariant, removeFont, removeKeyframe, removePaletteColor, removeSpacingToken, removeTheme, removeVariable, renameComponent, renamePaletteColor, renameSpacingToken, renameTheme, renameVariable, reorderNode, resetComponentVariantOverride, resetInstanceOverride, resetSlot, setAnimationTiming, setAnnotation, setBlur, setComponentSlot, setFontVariable, setFrameLayout, setFrameStyle, setFrameTheme, setIcon, setImageStyle, setInstanceOverride, setInstanceVariant, setKeyframe, setLayoutPositioning, setMask, setNodeGeometry, setNodeSizeConstraint, setNodeStyle, setNote, setNumberVariable, setNumberVariableTheme, setOpacity, setPaletteColor, setPaletteThemeColor, setPath, setRotation, setShadows, setSpacingToken, setTextContent, setTextMarkRange, setTextStyle, type SizeAxis, type SizeConstraintPatch, type SpacingAxis, toggleFlip, toggleVisibility, updateComponentProperty } from "@/document/commands/index.ts";
import type { AnimatableProperty, Document, DocumentNode, FrameStyle, Geometry, ImageStyle, InstanceOverride, Keyframe, PathFillRule, RectangleStyle, Shadow, TextMarkRangeEdit, TextStyle, VariableTarget, VariableType, VectorPathCommand } from "@/document/types";

import { selectAllIds, toggleSelection } from "@/pages/editor/selection";

export function useEditorActions(session: ReturnType<typeof useEditorDocument>, playback: { playhead: number; scrollProgress: number }) {
  const { designRef, selected, selectedId, selectedIds, setSelectedId, setSelectedIds, setError, applyDocument, recordDocument, withFileOperation, agentApi, mcpSession } = session;
  const creation = useElementCreation(session);
  const [isExporting, setIsExporting] = useState(false);
  const exporting = useRef(false);

  function deleteSelected() {
    if (!selectedId) return;
    const result = selectedIds.length > 1 ? deleteNodes(designRef.current, selectedIds) : deleteNode(designRef.current, selectedId);
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    recordDocument(result.value);
    setSelectedIds([]);
  }

  function duplicateSelected() {
    if (!selectedId) return;
    const result = duplicateNode(designRef.current, selectedId);
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    recordDocument(result.value.document);
    setSelectedId(result.value.node.id);
  }

  function createComponentFromSelected() {
    if (selected?.type !== "frame") return;
    const result = createComponent(designRef.current, { sourceId: selected.id, name: selected.name });
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    recordDocument(result.value.document);
  }

  function placeInstance(componentId: string) {
    const offset = (designRef.current.children.length % 6) * 28;
    const result = createInstance(designRef.current, { componentRef: componentId, x: 80 + offset, y: 80 + offset });
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    recordDocument(result.value.document);
    setSelectedId(result.value.node.id);
  }

  function renameDefinition(componentId: string, name: string) {
    const result = renameComponent(designRef.current, componentId, name);
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    recordDocument(result.value);
  }

  function removeDefinition(componentId: string) {
    const result = removeComponent(designRef.current, componentId);
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    recordDocument(result.value);
  }

  function duplicateDefinition(componentId: string) {
    const result = duplicateComponent(designRef.current, componentId);
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    recordDocument(result.value.document);
  }

  function setOverride(instanceId: string, childId: string, patch: InstanceOverride) {
    applyDocument(setInstanceOverride(designRef.current, instanceId, childId, patch, overrideValueIssues));
  }

  function resetOverride(instanceId: string, childId: string) {
    applyDocument(resetInstanceOverride(designRef.current, instanceId, childId, overrideValueIssues));
  }

  function fillInstanceSlot(instanceId: string, key: string, nodeId: string) {
    applyDocument(fillSlot(designRef.current, instanceId, key, [nodeId]));
  }

  function resetInstanceSlot(instanceId: string, key: string) {
    applyDocument(resetSlot(designRef.current, instanceId, key));
  }

  function setDefinitionSlot(componentId: string, nodeId: string, slot: boolean) {
    applyDocument(setComponentSlot(designRef.current, componentId, nodeId, slot));
  }

  // 選んだ・ドロップしたフォントファイルを順に取り込み、1回の変更として残す（Undo 1回で戻る）。取り込めないファイルは理由を出して飛ばす。
  // 読み込みを待つ間の編集を残すため、すべて読み終えてから、その時点の文書へまとめて足す。
  async function importFonts(files: File[]) {
    const { documentSessionId } = mcpSession.info();
    const loaded = await Promise.all(files.map((file) => file.arrayBuffer().then((buffer) => new Uint8Array(buffer), () => null)));
    if (mcpSession.info().documentSessionId !== documentSessionId) {
      setError("フォントの読み込み中に文書が切り替わったため、取り込みを中止しました");
      return;
    }
    let current = designRef.current;
    const errors: string[] = [];
    files.forEach((file, index) => {
      const bytes = loaded[index];
      if (!bytes) { errors.push(`${file.name}: ファイルを読み取れません`); return; }
      const added = addFont(current, bytes);
      if (Result.isFailure(added)) { errors.push(`${file.name}: ${added.error.message}`); return; }
      current = added.value.document;
    });
    if (current !== designRef.current) recordDocument(current);
    if (errors.length > 0) setError(errors.join("\n"));
  }

  /**
   * 上書きの状態のプロパティで使う編集の操作。ふだんの操作と同じ形で、要素の代わりに上書き（または組み合わせの差分）を変える。
   * `commit` は、定義に上書きを重ねた要素をふだんの編集コマンドで変えた結果を、上書きとして文書に重ねる。
   */
  function overrideHandlers(commit: (edit: (document: Document, id: string) => Result.Result<Document, Error>) => Result.Result<Document, Error>) {
    const editOverride = (edit: (document: Document, id: string) => Result.Result<Document, Error>) => applyDocument(commit(edit));
    const change = <T,>(command: (document: Document, id: string, value: T) => Result.Result<Document, Error>) =>
      (value: T) => editOverride((document, id) => command(document, id, value));
    return {
      onGeometry: (value: Geometry, shown: Geometry) => editOverride((document, id) => setNodeGeometry(document, id, value, shown)),
      onRotation: change(setRotation),
      onOpacity: change(setOpacity),
      onShadows: change(setShadows),
      onBlur: change(setBlur),
      onAnnotation: change(setAnnotation),
      onTextContent: change(setTextContent),
      onIcon: change(setIcon),
      onTextStyle: change(setTextStyle),
      onTextMarkRange: change(setTextMarkRange),
      onShapeStyle: change(setNodeStyle),
      onPath: change(setPath),
      onFrameStyle: change(setFrameStyle),
      onFrameLayout: change(setFrameLayout),
      onImageStyle: change(setImageStyle),
      onLayoutPositioning: (positioning: LayoutPositioning, shown?: Geometry) => editOverride((document, id) => setLayoutPositioning(document, id, positioning, shown)),
      onSizeConstraint: (axis: SizeAxis, patch: SizeConstraintPatch, shown?: { width: number; height: number }) =>
        editOverride((document, id) => setNodeSizeConstraint(document, id, axis, patch, shown)),
      onFlip: (axis: "x" | "y") => editOverride((document, id) => toggleFlip(document, [id], axis)),
      onBindVariable: (target: VariableTarget, variableId: string | null) => editOverride((document, id) => bindVariable(document, id, target, variableId)),
      onFrameTheme: (theme: string | null) => editOverride((document, id) => setFrameTheme(document, id, theme)),
    };
  }

  /** インスタンス `instanceId` の子 `childId` の上書きを、ふだんのプロパティで編集する操作。 */
  function overrideInspector(instanceId: string, childId: string, base: DocumentNode) {
    return {
      ...overrideHandlers((edit) => editInstanceOverride(designRef.current, instanceId, childId, base, edit, overrideValueIssues)),
      onResetAll: () => resetOverride(instanceId, childId),
      onReset: (paths: string[]) => resetOverrideKeys(instanceId, childId, paths),
    };
  }

  /** コンポーネント `componentId` の組み合わせ `values` の、子 `childId` の差分を、ふだんのプロパティで編集する操作。 */
  function variantOverrideInspector(componentId: string, values: Record<string, string>, childId: string, base: DocumentNode) {
    return {
      ...overrideHandlers((edit) => editComponentVariantOverride(designRef.current, componentId, values, childId, base, edit, overrideValueIssues)),
      onResetAll: () => applyDocument(resetComponentVariantOverride(designRef.current, componentId, values, childId, overrideValueIssues)),
      onReset: (paths: string[]) => applyDocument(resetComponentVariantOverride(designRef.current, componentId, values, childId, overrideValueIssues, paths)),
    };
  }

  function resetOverrideKeys(instanceId: string, childId: string, paths: string[]) {
    applyDocument(resetInstanceOverride(designRef.current, instanceId, childId, overrideValueIssues, paths));
  }

  function resetOverrideVisibility(instanceId: string, childId: string) {
    applyDocument(resetInstanceOverride(designRef.current, instanceId, childId, overrideValueIssues, ["visible"]));
  }

  // 表示の切り換え。複数を選んでいれば、1つでも表示中なら全部を隠し、全部が隠れていれば全部を表示する。
  function toggleVisible(ids: string[]): boolean {
    if (ids.length === 0) return false;
    applyDocument(toggleVisibility(designRef.current, ids));
    return true;
  }

  // 反転の切り換え。選んでいる要素をそれぞれの中心で裏返す。
  function flip(ids: string[], axis: "x" | "y"): boolean {
    if (ids.length === 0) return false;
    applyDocument(toggleFlip(designRef.current, ids, axis));
    return true;
  }

  function detachSelectedInstance() {
    if (!selectedId) return;
    const result = detachInstance(designRef.current, selectedId);
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    recordDocument(result.value.document);
    setSelectedId(result.value.node.id);
  }

  async function exportSelectedFrame() {
    if (selected?.type !== "frame" || exporting.current) return;
    exporting.current = true;
    setIsExporting(true);
    try {
      // 含める設定のメモは、内容に合わせた高さで重なりを判断して、フレームの上に重ねる。
      const laidOut = resolveDocumentLayout(resolveDocumentInstances(designRef.current), { measure: measureNode });
      const bounds = absoluteGeometry(laidOut, selected.id);
      const notes = bounds ? exportableNotes(laidOut, bounds) : [];
      const rendered = await renderFramePng(selected, undefined, { timeMs: playback.playhead, scrollProgress: playback.scrollProgress, components: designRef.current.components, spacing: designRef.current.spacing, fonts: designRef.current.fonts, notes }, designRef.current.palette);
      if (Result.isFailure(rendered)) { setError(rendered.error.message); return; }
      const name = selected.name.trim().replace(/[\\/:*?"<>|]/g, "_") || "frame";
      const saved = await savePng(pngFiles, rendered.value, `${name}.png`);
      if (Result.isFailure(saved)) setError(saved.error.message);
      else if (saved.value !== null) setError(null);
    } finally {
      exporting.current = false;
      setIsExporting(false);
    }
  }

  function renameSelected(name: string) {
    if (!selected) return;
    const result = agentApi.rename(selected.id, name);
    if (Result.isFailure(result)) setError(result.error.message);
  }

  function changeSelected<T>(value: T, command: (document: typeof designRef.current, id: string, value: T) => ReturnType<typeof setNodeGeometry>) {
    if (selected) applyDocument(command(designRef.current, selected.id, value));
  }

  function reorderLayer(id: string, direction: LayerDirection) {
    applyDocument(reorderNode(designRef.current, id, direction));
  }

  function selectLayer(id: string, additive?: boolean) {
    if (additive) setSelectedIds((ids) => toggleSelection(ids, id));
    else setSelectedId(id);
  }

  function createPaletteColor() {
    const names = new Set(designRef.current.palette.map((item) => item.name));
    let number = 1;
    while (names.has(`色 ${number}`)) number++;
    const result = addPaletteColor(designRef.current, { name: `色 ${number}`, color: "#000000" });
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    recordDocument(result.value.document);
  }

  function renamePalette(id: string, name: string) {
    applyDocument(renamePaletteColor(designRef.current, id, name));
  }

  function recolorPalette(id: string, color: string) {
    applyDocument(setPaletteColor(designRef.current, id, color));
  }

  function deletePalette(id: string) {
    applyDocument(removePaletteColor(designRef.current, id));
  }

  function duplicatePalette(id: string) {
    const result = duplicatePaletteColor(designRef.current, id);
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    recordDocument(result.value.document);
  }

  async function importPaletteFromFile() {
    const opened = await withFileOperation(() => openDocumentFile(documentFiles), () => Result.succeed(null));
    if (Result.isFailure(opened)) { setError(opened.error.message); return; }
    if (opened.value === null) return;
    const entries = opened.value.document.palette.map((item) => ({ name: item.name, color: item.color }));
    if (entries.length === 0) { setError("取り込み元のドキュメントにパレットがありません"); return; }
    const result = importPalette(designRef.current, entries);
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    recordDocument(result.value.document);
  }

  // 選択中の要素を動かす。動かせる要素がないときは false を返し、キーの既定の動作を止めない。
  function nudgeSelected(dx: number, dy: number): boolean {
    if (selectedIds.length === 0) return false;
    const result = moveNodes(designRef.current, selectedIds, dx, dy);
    if (Result.isFailure(result)) { setError(result.error.message); return true; }
    recordDocument(result.value);
    return true;
  }

  return {
    ...creation,
    selectLayer,
    reorderLayer,
    edit: {
      deleteSelected: (): boolean => { if (!selectedId) return false; deleteSelected(); return true; },
      duplicateSelected: (): boolean => { if (!selectedId) return false; duplicateSelected(); return true; },
      selectAll: () => setSelectedIds(selectAllIds(designRef.current, selectedIds)),
      clearSelection: (): boolean => { if (selectedIds.length === 0) return false; setSelectedIds([]); return true; },
      nudgeSelected,
      toggleSelectedVisible: (): boolean => toggleVisible(selectedIds),
      flipSelected: (axis: "x" | "y"): boolean => flip(selectedIds, axis),
    },
    // レイヤーの目のボタン。選択には関わらず、押した行の要素だけを切り換える。
    toggleLayerVisible: (id: string) => { toggleVisible([id]); },
    spacingTokens: {
      onCreate: (name: string, value: number) => {
        const result = addSpacingToken(designRef.current, name, value);
        if (Result.isFailure(result)) { setError(result.error.message); return; }
        recordDocument(result.value.document);
      },
      onRename: (id: string, name: string) => applyDocument(renameSpacingToken(designRef.current, id, name)),
      onValue: (id: string, value: number) => applyDocument(setSpacingToken(designRef.current, id, value)),
      onRemove: (id: string) => applyDocument(removeSpacingToken(designRef.current, id)),
    },
    palette: {
      onCreate: createPaletteColor,
      onRename: renamePalette,
      onRecolor: recolorPalette,
      onDelete: deletePalette,
      onDuplicate: duplicatePalette,
      onImport: () => { void importPaletteFromFile(); },
      onSetThemeColor: (id: string, theme: string, color: string | null) => applyDocument(setPaletteThemeColor(designRef.current, id, theme, color)),
    },
    variables: {
      onCreate: (type: VariableType) => {
        const result = addVariable(designRef.current, { type });
        if (Result.isFailure(result)) { setError(result.error.message); return; }
        recordDocument(result.value.document);
      },
      onRename: (id: string, name: string) => applyDocument(renameVariable(designRef.current, id, name)),
      onDuplicate: (id: string) => {
        const result = duplicateVariable(designRef.current, id);
        if (Result.isFailure(result)) { setError(result.error.message); return; }
        recordDocument(result.value.document);
      },
      onRemove: (id: string) => applyDocument(removeVariable(designRef.current, id)),
      onSetNumber: (id: string, value: number) => applyDocument(setNumberVariable(designRef.current, id, value)),
      onSetNumberTheme: (id: string, theme: string, value: number | null) => applyDocument(setNumberVariableTheme(designRef.current, id, theme, value)),
      onSetFont: (id: string, patch: { family?: string; weight?: number }) => applyDocument(setFontVariable(designRef.current, id, patch)),
    },
    fonts: {
      onImport: (files: File[]) => { void importFonts(files); },
      onRemove: (id: string) => applyDocument(removeFont(designRef.current, id)),
    },
    themes: {
      onCreate: () => {
        const result = addTheme(designRef.current);
        if (Result.isFailure(result)) { setError(result.error.message); return; }
        recordDocument(result.value.document);
      },
      onRename: (from: string, to: string) => applyDocument(renameTheme(designRef.current, from, to)),
      onRemove: (theme: string) => applyDocument(removeTheme(designRef.current, theme)),
    },
    inspector: {
      onRename: renameSelected,
      onGeometry: (value: Geometry, shown: Geometry) => { if (selected) applyDocument(setNodeGeometry(designRef.current, selected.id, value, shown)); },
      onRotation: (value: number) => changeSelected(value, setRotation),
      onOpacity: (value: number) => changeSelected(value, setOpacity),
      onShadows: (value: Shadow[]) => changeSelected(value, setShadows),
      onBlur: (value: number) => changeSelected(value, setBlur),
      onMask: (value: boolean) => changeSelected(value, setMask),
      onTextContent: (value: string) => changeSelected(value, setTextContent),
      onNote: (value: NotePatch) => changeSelected(value, setNote),
      onAnnotation: (value: string | null) => changeSelected(value, setAnnotation),
      onIcon: (value: IconPatch) => changeSelected(value, setIcon),
      onTextStyle: (value: Partial<TextStyle>) => changeSelected(value, setTextStyle),
      onTextMarkRange: (value: TextMarkRangeEdit) => changeSelected(value, setTextMarkRange),
      onShapeStyle: (value: Partial<RectangleStyle>) => changeSelected(value, setNodeStyle),
      onPath: (value: { commands?: VectorPathCommand[]; fillRule?: PathFillRule }) => changeSelected(value, setPath),
      onFrameStyle: (value: Partial<FrameStyle>) => changeSelected(value, setFrameStyle),
      onFrameLayout: (value: FrameLayoutPatch) => changeSelected(value, setFrameLayout),
      onLayoutPositioning: (positioning: LayoutPositioning, shown?: Geometry) => {
        if (selected) applyDocument(setLayoutPositioning(designRef.current, selected.id, positioning, shown));
      },
      onSizeConstraint: (axis: SizeAxis, patch: SizeConstraintPatch, shown?: { width: number; height: number }) => {
        if (selected) applyDocument(setNodeSizeConstraint(designRef.current, selected.id, axis, patch, shown));
      },
      onImageStyle: (value: Partial<ImageStyle>) => changeSelected(value, setImageStyle),
      onDuplicate: duplicateSelected,
      onDelete: deleteSelected,
      onReorder: (direction: LayerDirection) => { if (selectedId) reorderLayer(selectedId, direction); },
      onAlign: (alignment: Alignment) => applyDocument(alignNodes(designRef.current, selectedIds, alignment)),
      onAlignTextIcon: () => applyDocument(alignTextIcon(designRef.current, selectedIds, countRenderedTextLines)),
      onDistribute: (axis: SpacingAxis, mode: "equal" | number) => applyDocument(distributeNodes(designRef.current, selectedIds, axis, mode)),
      onExportFrame: () => { void exportSelectedFrame(); },
      onToggleVisible: () => { toggleVisible(selectedIds); },
      onFlip: (axis: "x" | "y") => { flip(selectedIds, axis); },
      onBindVariable: (target: VariableTarget, id: string | null) => { if (selected) applyDocument(bindVariable(designRef.current, selected.id, target, id)); },
      onFrameTheme: (theme: string | null) => { if (selected) applyDocument(setFrameTheme(designRef.current, selected.id, theme)); },
      isExporting,
    },
    components: {
      onCreateFromSelected: createComponentFromSelected,
      onPlaceInstance: placeInstance,
      onRename: renameDefinition,
      onDuplicate: duplicateDefinition,
      onRemove: removeDefinition,
      onSetOverride: setOverride,
      onResetOverrideVisibility: resetOverrideVisibility,
      onFillSlot: fillInstanceSlot,
      onResetSlot: resetInstanceSlot,
      onSetSlot: setDefinitionSlot,
      onDetach: detachSelectedInstance,
      onAddProperty: (componentId: string, name: string, values: string[]) => applyDocument(addComponentProperty(designRef.current, componentId, name, values)),
      onUpdateProperty: (componentId: string, name: string, patch: { name?: string; values?: string[]; renames?: Record<string, string> }) =>
        applyDocument(updateComponentProperty(designRef.current, componentId, name, patch)),
      onRemoveProperty: (componentId: string, name: string) => applyDocument(removeComponentProperty(designRef.current, componentId, name)),
      onAddVariant: (componentId: string, values: Record<string, string>) => applyDocument(addComponentVariant(designRef.current, componentId, values)),
      onRemoveVariant: (componentId: string, values: Record<string, string>) => applyDocument(removeComponentVariant(designRef.current, componentId, values)),
      onSetInstanceVariant: (instanceId: string, values: Record<string, string>) => applyDocument(setInstanceVariant(designRef.current, instanceId, values)),
      overrideInspector,
      variantOverrideInspector,
    },
    timeline: {
      // 足したアニメーションの ID を返す。タイムラインとプロパティは、足したアニメーションを開くのに使う。
      onAddAnimation: (): string | null => {
        if (!selectedId) return null;
        const result = addAnimation(designRef.current, selectedId, { name: "アニメーション", trigger: "load" });
        if (Result.isFailure(result)) { setError(result.error.message); return null; }
        recordDocument(result.value.document);
        return result.value.animation.id;
      },
      onRemoveAnimation: (animationId: string) => {
        if (selectedId) applyDocument(removeAnimation(designRef.current, selectedId, animationId));
      },
      onSetTiming: (animationId: string, patch: AnimationTimingPatch) => {
        if (selectedId) applyDocument(setAnimationTiming(designRef.current, selectedId, animationId, patch));
      },
      onAddKeyframe: (animationId: string, property: AnimatableProperty, keyframe: Keyframe) => {
        if (selectedId) applyDocument(addKeyframe(designRef.current, selectedId, animationId, property, keyframe));
      },
      onSetKeyframe: (animationId: string, property: AnimatableProperty, time: number, patch: KeyframePatch) => {
        if (selectedId) applyDocument(setKeyframe(designRef.current, selectedId, animationId, property, time, patch));
      },
      onRemoveKeyframe: (animationId: string, property: AnimatableProperty, time: number) => {
        if (selectedId) applyDocument(removeKeyframe(designRef.current, selectedId, animationId, property, time));
      },
    },
  };
}
