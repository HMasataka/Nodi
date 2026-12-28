import { overrideValueIssues } from "@/persistence/format.ts";
import { Result } from "@praha/byethrow";
import { useRef, useState } from "react";

import { countRenderedTextLines } from "@/pages/editor/textIconMeasurement.ts";
import { documentFiles } from "@/ipc/documentFiles";
import type { EditorSession } from "@/pages/editor/hooks/useEditorDocument";
import { numberedName } from "@/document/commands/naming.ts";
import { openDocumentFile } from "@/persistence/documentFile.ts";
import { pngFiles } from "@/ipc/pngFiles";
import { renderFramePng } from "@/export/framePng";
import { savePng } from "@/export/savePng";
import { useElementCreation } from "@/pages/editor/hooks/useElementCreation";
import { addAnimation, addComponentProperty, addComponentVariant, addFont, addKeyframe, addPaletteColor, addSpacingToken, addTheme, addVariable, type Alignment, alignNodes, alignTextIcon, type AnimationTimingPatch, bindVariable, createComponent, createInstance, deleteNode, deleteNodes, detachInstance, distributeNodes, duplicateComponent, duplicateNode, duplicatePaletteColor, duplicateVariable, editComponentVariantOverride, editInstanceOverride, fillSlot, importPalette, type KeyframePatch, type LayerDirection, type LayoutPositioning, moveNodes, type NotePatch, removeAnimation, removeComponent, removeComponentProperty, removeComponentVariant, removeFont, removeKeyframe, removePaletteColor, removeSpacingToken, removeTheme, removeVariable, renameComponent, renamePaletteColor, renameSpacingToken, renameTheme, renameVariable, reorderNode, resetComponentVariantOverride, resetInstanceOverride, resetSlot, setAnimationTiming, setAnnotation, setBlur, setComponentSlot, setFontVariable, setFrameLayout, setFrameStyle, setFrameTheme, setIcon, setImageStyle, setInstanceOverride, setInstanceVariant, setKeyframe, setLayoutPositioning, setMask, setNodeGeometry, setNodeSizeConstraint, setNodeStyle, setNote, setNumberVariable, setNumberVariableTheme, setOpacity, setPaletteColor, setPaletteThemeColor, setPath, setRotation, setShadows, setSpacingToken, setTextContent, setTextMarkRange, setTextStyle, type SizeAxis, type SizeConstraintPatch, type SpacingAxis, toggleFlip, toggleVisibility, updateComponentProperty } from "@/document/commands/index.ts";
import type { AnimatableProperty, Document, DocumentNode, Geometry, ImageStyle, InstanceOverride, Keyframe, VariableTarget, VariableType } from "@/document/types";

import { selectAllIds, toggleSelection } from "@/pages/editor/selection";

type NodeEdit = (document: Document, id: string) => Result.Result<Document, Error>;

export function useEditorActions(session: EditorSession, playback: { playhead: number; scrollProgress: number }) {
  const { state: { selected, selectedId, selectedIds }, editor, agentApi } = session;
  const { setSelectedId, setSelectedIds, setError, reportFailure, applyDocument, applyEdit, recordDocument, previewEdit, finishPreview, withFileOperation } = editor;
  const creation = useElementCreation(session);
  const [isExporting, setIsExporting] = useState(false);
  const exporting = useRef(false);

  function deleteSelected() {
    if (!selectedId) return;
    const result = selectedIds.length > 1 ? deleteNodes(editor.design(), selectedIds) : deleteNode(editor.design(), selectedId);
    if (applyDocument(result)) setSelectedIds([]);
  }

  function duplicateSelected() {
    if (!selectedId) return;
    const created = applyEdit(duplicateNode(editor.design(), selectedId));
    if (created) setSelectedId(created.node.id);
  }

  function createComponentFromSelected() {
    if (selected?.type !== "frame") return;
    applyEdit(createComponent(editor.design(), { sourceId: selected.id, name: selected.name }));
  }

  function placeInstance(componentId: string) {
    const offset = (editor.design().children.length % 6) * 28;
    const created = applyEdit(createInstance(editor.design(), { componentRef: componentId, x: 80 + offset, y: 80 + offset }));
    if (created) setSelectedId(created.node.id);
  }

  function renameDefinition(componentId: string, name: string) {
    applyDocument(renameComponent(editor.design(), componentId, name));
  }

  function removeDefinition(componentId: string) {
    applyDocument(removeComponent(editor.design(), componentId));
  }

  function duplicateDefinition(componentId: string) {
    applyEdit(duplicateComponent(editor.design(), componentId));
  }

  function setOverride(instanceId: string, childId: string, patch: InstanceOverride) {
    applyDocument(setInstanceOverride(editor.design(), instanceId, childId, patch, overrideValueIssues));
  }

  function resetOverride(instanceId: string, childId: string) {
    applyDocument(resetInstanceOverride(editor.design(), instanceId, childId, overrideValueIssues));
  }

  function fillInstanceSlot(instanceId: string, key: string, nodeId: string) {
    applyDocument(fillSlot(editor.design(), instanceId, key, [nodeId]));
  }

  function resetInstanceSlot(instanceId: string, key: string) {
    applyDocument(resetSlot(editor.design(), instanceId, key));
  }

  function setDefinitionSlot(componentId: string, nodeId: string, slot: boolean) {
    applyDocument(setComponentSlot(editor.design(), componentId, nodeId, slot));
  }

  // 選んだ・ドロップしたフォントファイルを順に取り込み、1回の変更として残す（Undo 1回で戻る）。取り込めないファイルは理由を出して飛ばす。
  // 読み込みを待つ間の編集を残すため、すべて読み終えてから、その時点の文書へまとめて足す。
  async function importFonts(files: File[]) {
    const { documentSessionId } = editor.get();
    const loaded = await Promise.all(files.map((file) => file.arrayBuffer().then((buffer) => new Uint8Array(buffer), () => null)));
    if (editor.get().documentSessionId !== documentSessionId) {
      setError("フォントの読み込み中に文書が切り替わったため、取り込みを中止しました");
      return;
    }
    let current = editor.design();
    const errors: string[] = [];
    files.forEach((file, index) => {
      const bytes = loaded[index];
      if (!bytes) { errors.push(`${file.name}: ファイルを読み取れません`); return; }
      const added = addFont(current, bytes);
      if (Result.isFailure(added)) { errors.push(`${file.name}: ${added.error.message}`); return; }
      current = added.value.document;
    });
    if (current !== editor.design() && !recordDocument(current)) return;
    if (errors.length > 0) setError(errors.join("\n"));
  }

  // プロパティの編集の操作。`target` は、選択中の要素や上書きなど、編集を当てる先ごとの文書の変え方。当てる先がなければ undefined を返す。
  function nodeHandlers(target: (edit: NodeEdit) => ReturnType<NodeEdit> | undefined) {
    const apply = (edit: NodeEdit) => {
      const result = target(edit);
      if (result) applyDocument(result);
    };
    const change = <T,>(command: (document: Document, id: string, value: T) => ReturnType<NodeEdit>) =>
      (value: T) => apply((document, id) => command(document, id, value));
    return {
      onGeometry: (value: Geometry, shown: Geometry) => apply((document, id) => setNodeGeometry(document, id, value, shown)),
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
      onImageStylePreview: (value: Partial<ImageStyle>) => {
        const result = target((document, id) => setImageStyle(document, id, value));
        if (result) previewEdit(result);
      },
      onLayoutPositioning: (positioning: LayoutPositioning, shown?: Geometry) => apply((document, id) => setLayoutPositioning(document, id, positioning, shown)),
      onSizeConstraint: (axis: SizeAxis, patch: SizeConstraintPatch, shown?: { width: number; height: number }) =>
        apply((document, id) => setNodeSizeConstraint(document, id, axis, patch, shown)),
      onFlip: (axis: "x" | "y") => apply((document, id) => toggleFlip(document, [id], axis)),
      onBindVariable: (variableTarget: VariableTarget, variableId: string | null) => apply((document, id) => bindVariable(document, id, variableTarget, variableId)),
      onFrameTheme: (theme: string | null) => apply((document, id) => setFrameTheme(document, id, theme)),
    };
  }

  /** インスタンス `instanceId` の子 `childId` の上書きを、ふだんのプロパティで編集する操作。 */
  function overrideInspector(instanceId: string, childId: string, base: DocumentNode) {
    return {
      ...nodeHandlers((edit) => editInstanceOverride(editor.design(), instanceId, childId, base, edit, overrideValueIssues)),
      onResetAll: () => resetOverride(instanceId, childId),
      onReset: (paths: string[]) => resetOverrideKeys(instanceId, childId, paths),
    };
  }

  /** コンポーネント `componentId` の組み合わせ `values` の、子 `childId` の差分を、ふだんのプロパティで編集する操作。 */
  function variantOverrideInspector(componentId: string, values: Record<string, string>, childId: string, base: DocumentNode) {
    return {
      ...nodeHandlers((edit) => editComponentVariantOverride(editor.design(), componentId, values, childId, base, edit, overrideValueIssues)),
      onResetAll: () => applyDocument(resetComponentVariantOverride(editor.design(), componentId, values, childId, overrideValueIssues)),
      onReset: (paths: string[]) => applyDocument(resetComponentVariantOverride(editor.design(), componentId, values, childId, overrideValueIssues, paths)),
    };
  }

  function resetOverrideKeys(instanceId: string, childId: string, paths: string[]) {
    applyDocument(resetInstanceOverride(editor.design(), instanceId, childId, overrideValueIssues, paths));
  }

  function resetOverrideVisibility(instanceId: string, childId: string) {
    applyDocument(resetInstanceOverride(editor.design(), instanceId, childId, overrideValueIssues, ["visible"]));
  }

  // 表示の切り換え。複数を選んでいれば、1つでも表示中なら全部を隠し、全部が隠れていれば全部を表示する。
  function toggleVisible(ids: string[]): boolean {
    if (ids.length === 0) return false;
    applyDocument(toggleVisibility(editor.design(), ids));
    return true;
  }

  // 反転の切り換え。選んでいる要素をそれぞれの中心で裏返す。
  function flip(ids: string[], axis: "x" | "y"): boolean {
    if (ids.length === 0) return false;
    applyDocument(toggleFlip(editor.design(), ids, axis));
    return true;
  }

  function detachSelectedInstance() {
    if (!selectedId) return;
    const created = applyEdit(detachInstance(editor.design(), selectedId));
    if (created) setSelectedId(created.node.id);
  }

  async function exportSelectedFrame() {
    if (selected?.type !== "frame" || exporting.current) return;
    exporting.current = true;
    setIsExporting(true);
    try {
      const rendered = await renderFramePng(editor.design(), selected.id, undefined, { timeMs: playback.playhead, scrollProgress: playback.scrollProgress });
      if (reportFailure(rendered)) return;
      const name = selected.name.trim().replace(/[\\/:*?"<>|]/g, "_") || "frame";
      const saved = await savePng(pngFiles, rendered.value, `${name}.png`);
      if (reportFailure(saved)) return;
      if (saved.value !== null) setError(null);
    } finally {
      exporting.current = false;
      setIsExporting(false);
    }
  }

  function renameSelected(name: string) {
    if (!selected) return;
    reportFailure(agentApi.rename(selected.id, name));
  }

  const editSelected = (edit: NodeEdit) => selected && edit(editor.design(), selected.id);

  function reorderLayer(id: string, direction: LayerDirection) {
    applyDocument(reorderNode(editor.design(), id, direction));
  }

  function selectLayer(id: string, additive?: boolean) {
    if (additive) setSelectedIds((ids) => toggleSelection(ids, id));
    else setSelectedId(id);
  }

  function createPaletteColor() {
    applyEdit(addPaletteColor(editor.design(), { name: numberedName("色", editor.design().palette.map((item) => item.name)), color: "#000000" }));
  }

  function renamePalette(id: string, name: string) {
    applyDocument(renamePaletteColor(editor.design(), id, name));
  }

  function recolorPalette(id: string, color: string) {
    applyDocument(setPaletteColor(editor.design(), id, color));
  }

  function deletePalette(id: string) {
    applyDocument(removePaletteColor(editor.design(), id));
  }

  function duplicatePalette(id: string) {
    applyEdit(duplicatePaletteColor(editor.design(), id));
  }

  async function importPaletteFromFile() {
    const opened = await withFileOperation(() => openDocumentFile(documentFiles), () => Result.succeed(null));
    if (reportFailure(opened)) return;
    if (opened.value === null) return;
    const entries = opened.value.document.palette.map((item) => ({ name: item.name, color: item.color }));
    if (entries.length === 0) { setError("取り込み元のドキュメントにパレットがありません"); return; }
    applyEdit(importPalette(editor.design(), entries));
  }

  // 選択中の要素を動かす。動かせる要素がないときは false を返し、キーの既定の動作を止めない。
  function nudgeSelected(dx: number, dy: number): boolean {
    if (selectedIds.length === 0) return false;
    applyDocument(moveNodes(editor.design(), selectedIds, dx, dy));
    return true;
  }

  return {
    ...creation,
    selectLayer,
    reorderLayer,
    edit: {
      deleteSelected: (): boolean => { if (!selectedId) return false; deleteSelected(); return true; },
      duplicateSelected: (): boolean => { if (!selectedId) return false; duplicateSelected(); return true; },
      selectAll: () => setSelectedIds(selectAllIds(editor.design(), selectedIds)),
      clearSelection: (): boolean => { if (selectedIds.length === 0) return false; setSelectedIds([]); return true; },
      nudgeSelected,
      toggleSelectedVisible: (): boolean => toggleVisible(selectedIds),
      flipSelected: (axis: "x" | "y"): boolean => flip(selectedIds, axis),
    },
    // レイヤーの目のボタン。選択には関わらず、押した行の要素だけを切り換える。
    toggleLayerVisible: (id: string) => { toggleVisible([id]); },
    spacingTokens: {
      onCreate: (name: string, value: number) => { applyEdit(addSpacingToken(editor.design(), name, value)); },
      onRename: (id: string, name: string) => applyDocument(renameSpacingToken(editor.design(), id, name)),
      onValue: (id: string, value: number) => applyDocument(setSpacingToken(editor.design(), id, value)),
      onRemove: (id: string) => applyDocument(removeSpacingToken(editor.design(), id)),
    },
    palette: {
      onCreate: createPaletteColor,
      onRename: renamePalette,
      onRecolor: recolorPalette,
      onDelete: deletePalette,
      onDuplicate: duplicatePalette,
      onImport: () => { void importPaletteFromFile(); },
      onSetThemeColor: (id: string, theme: string, color: string | null) => applyDocument(setPaletteThemeColor(editor.design(), id, theme, color)),
    },
    variables: {
      onCreate: (type: VariableType) => { applyEdit(addVariable(editor.design(), { type })); },
      onRename: (id: string, name: string) => applyDocument(renameVariable(editor.design(), id, name)),
      onDuplicate: (id: string) => { applyEdit(duplicateVariable(editor.design(), id)); },
      onRemove: (id: string) => applyDocument(removeVariable(editor.design(), id)),
      onSetNumber: (id: string, value: number) => applyDocument(setNumberVariable(editor.design(), id, value)),
      onSetNumberTheme: (id: string, theme: string, value: number | null) => applyDocument(setNumberVariableTheme(editor.design(), id, theme, value)),
      onSetFont: (id: string, patch: { family?: string; weight?: number }) => applyDocument(setFontVariable(editor.design(), id, patch)),
    },
    fonts: {
      onImport: (files: File[]) => { void importFonts(files); },
      onRemove: (id: string) => applyDocument(removeFont(editor.design(), id)),
    },
    themes: {
      onCreate: () => { applyEdit(addTheme(editor.design())); },
      onRename: (from: string, to: string) => applyDocument(renameTheme(editor.design(), from, to)),
      onRemove: (theme: string) => applyDocument(removeTheme(editor.design(), theme)),
    },
    inspector: {
      onRename: renameSelected,
      ...nodeHandlers(editSelected),
      onMask: (value: boolean) => { if (selected) applyDocument(setMask(editor.design(), selected.id, value)); },
      onNote: (value: NotePatch) => { if (selected) applyDocument(setNote(editor.design(), selected.id, value)); },
      onPreviewEnd: finishPreview,
      onDuplicate: duplicateSelected,
      onDelete: deleteSelected,
      onReorder: (direction: LayerDirection) => { if (selectedId) reorderLayer(selectedId, direction); },
      onAlign: (alignment: Alignment) => applyDocument(alignNodes(editor.design(), selectedIds, alignment)),
      onAlignTextIcon: () => applyDocument(alignTextIcon(editor.design(), selectedIds, countRenderedTextLines)),
      onDistribute: (axis: SpacingAxis, mode: "equal" | number) => applyDocument(distributeNodes(editor.design(), selectedIds, axis, mode)),
      onExportFrame: () => { void exportSelectedFrame(); },
      onToggleVisible: () => { toggleVisible(selectedIds); },
      onFlip: (axis: "x" | "y") => { flip(selectedIds, axis); },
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
      onAddProperty: (componentId: string, name: string, values: string[]) => applyDocument(addComponentProperty(editor.design(), componentId, name, values)),
      onUpdateProperty: (componentId: string, name: string, patch: { name?: string; values?: string[]; renames?: Record<string, string> }) =>
        applyDocument(updateComponentProperty(editor.design(), componentId, name, patch)),
      onRemoveProperty: (componentId: string, name: string) => applyDocument(removeComponentProperty(editor.design(), componentId, name)),
      onAddVariant: (componentId: string, values: Record<string, string>) => applyDocument(addComponentVariant(editor.design(), componentId, values)),
      onRemoveVariant: (componentId: string, values: Record<string, string>) => applyDocument(removeComponentVariant(editor.design(), componentId, values)),
      onSetInstanceVariant: (instanceId: string, values: Record<string, string>) => applyDocument(setInstanceVariant(editor.design(), instanceId, values)),
      overrideInspector,
      variantOverrideInspector,
    },
    timeline: {
      // 足したアニメーションの ID を返す。タイムラインとプロパティは、足したアニメーションを開くのに使う。
      onAddAnimation: (): string | null => {
        if (!selectedId) return null;
        return applyEdit(addAnimation(editor.design(), selectedId, { name: "アニメーション", trigger: "load" }))?.animation.id ?? null;
      },
      onRemoveAnimation: (animationId: string) => {
        if (selectedId) applyDocument(removeAnimation(editor.design(), selectedId, animationId));
      },
      onSetTiming: (animationId: string, patch: AnimationTimingPatch) => {
        if (selectedId) applyDocument(setAnimationTiming(editor.design(), selectedId, animationId, patch));
      },
      onAddKeyframe: (animationId: string, property: AnimatableProperty, keyframe: Keyframe) => {
        if (selectedId) applyDocument(addKeyframe(editor.design(), selectedId, animationId, property, keyframe));
      },
      onSetKeyframe: (animationId: string, property: AnimatableProperty, time: number, patch: KeyframePatch) => {
        if (selectedId) applyDocument(setKeyframe(editor.design(), selectedId, animationId, property, time, patch));
      },
      onRemoveKeyframe: (animationId: string, property: AnimatableProperty, time: number) => {
        if (selectedId) applyDocument(removeKeyframe(editor.design(), selectedId, animationId, property, time));
      },
    },
  };
}
