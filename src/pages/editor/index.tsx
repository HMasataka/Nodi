import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { applyOverride } from "@/document/overrides.ts";
import { cameraWorldPoint } from "@/pages/editor/camera.ts";
import { Canvas } from "@/pages/editor/components/organisms/Canvas";
import { countRenderedTextLines } from "@/pages/editor/textIconMeasurement.ts";
import { createColorResolver } from "@/document/colorRef.ts";
import type { DocumentNode } from "@/document/types.ts";
import { embeddedFontFamilies } from "@/document/fonts.ts";
import { ErrorToast } from "@/pages/editor/components/molecules/ErrorToast";
import { fontFamilyUsage } from "@/document/fonts.ts";
import { fontFilesOf } from "@/pages/editor/components/organisms/AssetsPanel";
import { hasIcon } from "@/document/iconLibrary.ts";
import { instanceChildGeometry } from "@/document/geometry.ts";
import { LayersPanel } from "@/pages/editor/components/organisms/LayersPanel";
import { overrideTargetOf } from "@/pages/editor/components/molecules/InstanceOverrides";
import { PreviewStage } from "@/pages/editor/components/organisms/PreviewStage";
import { pushRecentIcon } from "@/pages/editor/components/molecules/IconPicker";
import { RecoveryDialog } from "@/pages/editor/components/organisms/RecoveryDialog";
import { resolveForScreen } from "@/rendering/resolveForScreen.ts";
import { selectableIds } from "@/pages/editor/selection";
import { slotAreas } from "@/pages/editor/slots.ts";
import { spacingTokenUsage } from "@/document/spacing.ts";
import { Timeline } from "@/pages/editor/components/organisms/Timeline";
import { useCanvasInteraction } from "@/pages/editor/hooks/useCanvasInteraction";
import { useEditorActions } from "@/pages/editor/hooks/useEditorActions";
import { useEditorDocument } from "@/pages/editor/hooks/useEditorDocument";
import { useEditorShortcuts } from "@/pages/editor/hooks/useEditorShortcuts";
import { usePanelLayout } from "@/pages/editor/hooks/usePanelLayout";
import { usePlayback } from "@/pages/editor/hooks/usePlayback";
import { activeAnimationTriggers, applyAnimations, applyScrollAnimations } from "@/document/animation.ts";
import { ColorResolverContext, PaletteContext } from "@/pages/editor/colorContext.ts";
import { definitionSlots, findVariant, variantDefinitionNode, variantUsage } from "@/document/instances.ts";
import { failedEmbeddedFontIds, loadEmbeddedFonts } from "@/rendering/fontLoader.ts";
import { findNode, findParent, inheritedTheme } from "@/document/commands/index.ts";
import { Inspector, type OverrideEditing } from "@/pages/editor/components/organisms/Inspector";
import { measureSelectionSpacing, measureTextIconAlignment } from "@/document/commands/index.ts";
import "@/App.css";

import { ActionChip } from "@/pages/editor/components/molecules/ActionChip";
import { AssetsPanel } from "@/pages/editor/components/organisms/AssetsPanel";
import { Dialog } from "@/pages/editor/components/molecules/Dialog";
import type { DrawTool } from "@/pages/editor/types";
import { FileChip } from "@/pages/editor/components/molecules/FileChip";
import { FloatingTools } from "@/pages/editor/components/molecules/FloatingTools";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { workspaceColumns } from "@/pages/editor/panelLayout.ts";

type LeftPanelTab = "layers" | "assets";
const RECENT_ICONS_KEY = "nodi.recentIcons";
const LEFT_PANEL_TABS: { value: LeftPanelTab; label: string }[] = [{ value: "layers", label: "レイヤー" }, { value: "assets", label: "アセット" }];

// 拡大・縮小のショートカット1回分の倍率。
const ZOOM_STEP = 1.25;

/** 文書に属さない画面の状態。文書を切り替えても残す。 */
function useWorkspaceState() {
  const panels = usePanelLayout();
  const [leftTab, setLeftTab] = useState<LeftPanelTab>("layers");
  const drawToolState = useState<DrawTool>("select");
  // 最近使ったアイコン。見る人ごとの便利な記録なので、ブラウザに残す（読めなければ空から始める）。
  const [recentIcons, setRecentIcons] = useState<string[]>(() => {
    try { const saved = JSON.parse(window.localStorage.getItem(RECENT_ICONS_KEY) ?? "[]"); return Array.isArray(saved) ? saved.filter((name) => typeof name === "string" && hasIcon("lucide", name)) : []; }
    catch { return []; }
  });
  const rememberIcon = (name: string) => setRecentIcons((current) => {
    const next = pushRecentIcon(current, name);
    try { window.localStorage.setItem(RECENT_ICONS_KEY, JSON.stringify(next)); } catch { /* 残せなくても使える */ }
    return next;
  });
  return { panels, leftTab, setLeftTab, drawToolState, recentIcons, rememberIcon };
}

function EditorPage() {
  const session = useEditorDocument();
  const workspace = useWorkspaceState();
  // 選んだ点や開いている欄など、文書に属する画面の状態は DocumentEditor より下に置く。文書を切り替えると作り直すので、前の文書の状態は残らない。
  return <DocumentEditor key={session.documentSession} session={session} workspace={workspace} />;
}

type DocumentEditorProps = { session: ReturnType<typeof useEditorDocument>; workspace: ReturnType<typeof useWorkspaceState> };

function DocumentEditor({ session, workspace }: DocumentEditorProps) {
  const { panels, leftTab, setLeftTab, drawToolState, recentIcons, rememberIcon } = workspace;
  const playback = usePlayback();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [clickedIds, setClickedIds] = useState<ReadonlySet<string>>(new Set());
  const [scrollProgress, setScrollProgress] = useState(0);
  // タイムラインで開いているアニメーション。プロパティのアニメーションの行からも切り換える。
  const [activeAnimationId, setActiveAnimationId] = useState<string | null>(null);
  // 上書きの状態で開いているインスタンスと要素。別の要素を選ぶと閉じたものとして扱う。
  const [overrideTarget, setOverrideTarget] = useState<{ instanceId: string; key: string } | null>(null);
  // アセットで選んだ組み合わせ。選んでいるあいだはキャンバスの要素を選ばず、右のプロパティでその組み合わせの差分を編集する。
  const [selectedVariant, setSelectedVariant] = useState<{ componentId: string; values: Record<string, string> } | null>(null);
  // プレビュー中か。選択がフレームでなくなったら（元に戻すなどで）プレビューを終える。
  const [previewing, setPreviewing] = useState(false);
  const closePreview = useCallback(() => setPreviewing(false), []);
  const actions = useEditorActions(session, { playhead: playback.playhead, scrollProgress });
  const interactionState = { hoveredIds: new Set(hoveredId ? [hoveredId] : []), clickedIds };
  const resolveTriggers = (node: DocumentNode) => activeAnimationTriggers(node, interactionState);
  const { history, design, selectedId, selectedIds, selected, error, setError, filePath, isBusy, isDirty,
    confirmation, isDialogOpen, recoveryStatus, restoreRecovery, discardRecovery, openFile, saveFile } = session;
  // 埋め込んだフォントを読み込み、終わったら文字を測り直す（読み込み前は代わりの書体の寸法になる）。
  const [fontsLoaded, setFontsLoaded] = useState(0);
  // 読み込めなかったフォントファイル。アセットのフォントファイルの行で示す。
  const [failedFontIds, setFailedFontIds] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    void loadEmbeddedFonts(design.fonts).then(async (result) => {
      if (!active) return;
      if (Result.isFailure(result)) setError(result.error.message);
      const failed = await failedEmbeddedFontIds(design.fonts);
      if (!active) return;
      setFailedFontIds(failed);
      setFontsLoaded((count) => count + 1);
    });
    return () => { active = false; };
  }, [design.fonts, setError]);
  // fontsLoaded は読み込み後に測り直すための依存。
  const resolvedDesign = useMemo(() => resolveForScreen(design), [design, fontsLoaded]);
  const shownDesign = applyScrollAnimations(applyAnimations(resolvedDesign, playback.playhead, resolveTriggers), scrollProgress);
  const interaction = useCanvasInteraction(session, drawToolState, { resolved: resolvedDesign, shown: shownDesign });
  const selectable = useMemo(() => selectableIds(design), [design]);
  const overrideKey = overrideTarget && selected?.type === "instance" && overrideTarget.instanceId === selected.id ? overrideTarget.key : null;
  const slotOutlines = useMemo(() => selected?.type === "instance" ? slotAreas(design, resolvedDesign, new Set([selected.id])).map(({ bounds }) => bounds) : [], [design, resolvedDesign, selected]);
  const overrideBounds = useMemo(() => overrideKey && selectedId ? instanceChildGeometry(resolvedDesign, selectedId, overrideKey) : null, [overrideKey, selectedId, resolvedDesign]);
  const resolvedSelected = selectedId ? findNode(resolvedDesign, selectedId) : undefined;
  const shownGeometry = resolvedSelected ? { x: resolvedSelected.x, y: resolvedSelected.y, width: resolvedSelected.width, height: resolvedSelected.height } : undefined;
  const selectedParent = selectedId ? findParent(design, selectedId) : undefined;
  const inAutoLayout = selectedParent?.type === "frame" && selectedParent.layoutMode !== "none";
  const colorResolver = useMemo(() => createColorResolver(design.palette), [design.palette]);
  const spacingUsages = Object.fromEntries(design.spacing.map((token) => [token.id, spacingTokenUsage(design, token.id)]));
  const fileName = filePath?.split(/[\\/]/).pop() ?? "無題のドキュメント";
  const previewFrame = previewing && selected?.type === "frame" ? selected : null;
  const selectedComponentName = selected?.type === "instance" ? design.components.find((component) => component.id === selected.componentRef)?.name : undefined;
  const selectedDefinition = selected?.type === "instance" ? design.components.find((component) => component.id === selected.componentRef) : undefined;
  // 上書きの欄には、インスタンスが選んだ組み合わせの差分を当てた定義の値を出す。
  const selectedComponentNode = selected?.type === "instance" && selectedDefinition ? variantDefinitionNode(selectedDefinition, selected.variant) : undefined;
  const variantComponent = selectedVariant ? design.components.find((component) => component.id === selectedVariant.componentId) : undefined;
  const editingVariant = variantComponent && selectedVariant ? findVariant(variantComponent.variants, selectedVariant.values) : undefined;
  // キャンバスで要素を選んだら、組み合わせの編集を終える。
  useEffect(() => { if (selectedId) setSelectedVariant(null); }, [selectedId]);
  // 上書きの状態で開いている要素。定義の要素に、入れ子のインスタンスから受けた値とこのインスタンスの上書きを重ねた値を欄に出す。
  const overrideEditing = (() => {
    if (!overrideKey || selected?.type !== "instance" || !selectedComponentNode) return undefined;
    const target = overrideTargetOf(selectedComponentNode, design.components, overrideKey);
    if (!target) return undefined;
    const override = selected.overrides[overrideKey];
    const node = applyOverride(applyOverride(target.node, target.inner), override);
    const instanceId = selected.id;
    const { onResetAll, onReset, ...handlers } = actions.components.overrideInspector(instanceId, overrideKey, node);
    const editing: OverrideEditing = { instanceName: selected.name, node, override, inAutoLayout: target.inAutoLayout,
      onBack: () => setOverrideTarget(null), onResetAll, onReset };
    return { editing, handlers };
  })();
  const spacingX = selectedIds.length >= 3 ? measureSelectionSpacing(design, selectedIds, "x") : null;
  const spacingY = selectedIds.length >= 3 ? measureSelectionSpacing(design, selectedIds, "y") : null;
  const spacing = spacingX && spacingY ? Result.isFailure(spacingX) ? { error: spacingX.error.message }
    : Result.isFailure(spacingY) ? { error: spacingY.error.message }
      : { x: spacingX.value, y: spacingY.value } : undefined;
  const textIconResult = selectedIds.length === 2 && selectedIds.some((id) => findNode(design, id)?.type === "text")
    ? measureTextIconAlignment(design, selectedIds, countRenderedTextLines) : null;
  const textIcon = textIconResult ? Result.isFailure(textIconResult) ? { error: textIconResult.error.message }
    : { measurement: textIconResult.value } : undefined;
  const { drag, pathDrag, camera, zoom, zoomBy, zoomTo, fitAll, viewportRef, drawTool, setDrawTool, drawing, pen, selection, guides, selectedPathPoint,
    startDrag, startResize, continueDrag, finishDrag, stepHistory, startPan, continuePan, finishPan,
    onWorldPointerDown, updateDrawing, finishDrawing, cancelDrawing, updatePenCursor, finishPen,
    startPathPointDrag, continuePathPointDrag, finishPathPointDrag, cancelPathPointDrag,
    updateSelection, finishSelection, cancelSelection } = interaction;
  // ttf・otf のファイルをキャンバスへドロップすると、フォントファイルとして取り込む。
  const importFontsRef = useRef<(files: File[]) => void>(() => {});
  importFontsRef.current = actions.fonts.onImport;
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onDragOver = (event: DragEvent) => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); };
    const onDrop = (event: DragEvent) => {
      const files = event.dataTransfer ? fontFilesOf(event.dataTransfer.files) : [];
      if (files.length === 0) return;
      event.preventDefault();
      importFontsRef.current(files);
    };
    viewport.addEventListener("dragover", onDragOver);
    viewport.addEventListener("drop", onDrop);
    return () => { viewport.removeEventListener("dragover", onDragOver); viewport.removeEventListener("drop", onDrop); };
  }, [viewportRef]);
  const canUndo = history.past.length > 0 && !drag.current && !pathDrag.current;
  const canRedo = history.future.length > 0 && !drag.current && !pathDrag.current;
  useEditorShortcuts({
    save: () => { void saveFile(); },
    open: () => { void openFile(); },
    undo: () => stepHistory("undo"),
    redo: () => stepHistory("redo"),
    tool: ({ tool }) => setDrawTool(tool),
    delete: actions.edit.deleteSelected,
    duplicate: () => { actions.edit.duplicateSelected(); },
    selectAll: actions.edit.selectAll,
    toggleVisible: actions.edit.toggleSelectedVisible,
    flip: ({ axis }) => actions.edit.flipSelected(axis),
    // 作成ツールを選んでいるときは選択ツールに戻し、選択ツールのときは選択を外す。
    deselect: () => {
      if (drawTool !== "select") { setDrawTool("select"); return true; }
      return actions.edit.clearSelection();
    },
    nudge: ({ dx, dy }) => drag.current || pathDrag.current ? true : actions.edit.nudgeSelected(dx, dy),
    reorder: ({ direction }) => { if (selectedId) actions.reorderLayer(selectedId, direction); },
    zoomIn: () => zoomBy(ZOOM_STEP),
    zoomOut: () => zoomBy(1 / ZOOM_STEP),
    zoomReset: () => zoomTo(1),
    zoomFit: fitAll,
    togglePanel: ({ panel }) => panels.toggle(panel),
    togglePreview: () => {
      if (previewFrame) { setPreviewing(false); return; }
      if (selected?.type !== "frame") return false;
      setPreviewing(true);
    },
  }, isDialogOpen);

  return <ColorResolverContext.Provider value={colorResolver}>
    <PaletteContext.Provider value={design.palette}>
    <main className="app-shell">
    <div className="workspace" style={{ gridTemplateColumns: workspaceColumns(panels.layout) }}>
      {panels.layout.left && <div className="left-panels">
        <div className="left-panel-tabs">
          <Segmented<LeftPanelTab> label="左パネル" value={leftTab} onChange={setLeftTab} options={LEFT_PANEL_TABS} />
        </div>
        {leftTab === "layers"
          ? <LayersPanel nodes={design.children} selectedId={selectedId} selectedIds={selectedIds}
            onSelect={actions.selectLayer} onReorder={actions.reorderLayer} onToggleVisible={actions.toggleLayerVisible}
            slotsOf={(node) => { const definition = node.type === "instance" ? design.components.find((component) => component.id === node.componentRef) : undefined; return definition ? definitionSlots(definition.node) : []; }}
            onFillSlot={actions.components.onFillSlot} />
          : <AssetsPanel components={design.components} highlightedComponentId={selected?.type === "instance" ? selected.componentRef : null}
            onPlaceInstance={actions.components.onPlaceInstance} onRenameComponent={actions.components.onRename}
            onDuplicateComponent={actions.components.onDuplicate} onRemoveComponent={actions.components.onRemove} onSetComponentSlot={actions.components.onSetSlot}
            onAddComponentProperty={actions.components.onAddProperty} onUpdateComponentProperty={actions.components.onUpdateProperty}
            onRemoveComponentProperty={actions.components.onRemoveProperty} onAddComponentVariant={actions.components.onAddVariant}
            onRemoveComponentVariant={actions.components.onRemoveVariant}
            selectedVariant={editingVariant ? selectedVariant : null}
            onSelectVariant={(componentId, values) => { actions.edit.clearSelection(); setSelectedVariant({ componentId, values }); }}
            variantUsage={(componentId, values) => variantUsage(design, componentId, values)}
            palette={design.palette} onCreatePalette={actions.palette.onCreate} onImportPalette={actions.palette.onImport}
            onRenamePalette={actions.palette.onRename} onRecolorPalette={actions.palette.onRecolor}
            onDuplicatePalette={actions.palette.onDuplicate} onDeletePalette={actions.palette.onDelete}
            themes={design.themes ?? []} onCreateTheme={actions.themes.onCreate} onRenameTheme={actions.themes.onRename} onRemoveTheme={actions.themes.onRemove}
            onSetPaletteThemeColor={actions.palette.onSetThemeColor}
            variables={design.variables ?? []} fontFamilies={embeddedFontFamilies(design.fonts)}
            onCreateVariable={actions.variables.onCreate} onRenameVariable={actions.variables.onRename} onDuplicateVariable={actions.variables.onDuplicate}
            onRemoveVariable={actions.variables.onRemove} onSetNumberVariable={actions.variables.onSetNumber}
            onSetNumberVariableTheme={actions.variables.onSetNumberTheme} onSetFontVariable={actions.variables.onSetFont}
            fonts={design.fonts ?? []} failedFontIds={failedFontIds} fontUsage={(family) => fontFamilyUsage(design, family)}
            onImportFonts={actions.fonts.onImport} onRemoveFont={actions.fonts.onRemove}
            spacing={design.spacing} spacingUsages={spacingUsages}
            onCreateSpacing={actions.spacingTokens.onCreate} onRenameSpacing={actions.spacingTokens.onRename}
            onSetSpacing={actions.spacingTokens.onValue} onRemoveSpacing={actions.spacingTokens.onRemove} />}
      </div>}
      <div className="editor-center">
        <div className="canvas-stage">
          <Canvas design={shownDesign} slotOutlines={slotOutlines} slotDropBounds={interaction.slotDrop?.bounds ?? null} focusBounds={overrideBounds} selectedId={selectedId} selectedIds={selectedIds} spacing={spacing} textIcon={textIcon} zoom={zoom} viewportRef={viewportRef}
            drawTool={drawTool} drawing={drawing} pen={pen} selectedPathPoint={selectedPathPoint} selection={selection} selectable={selectable} guides={guides} camera={camera}
            onNodePointerDown={startDrag} onResizePointerDown={startResize} onNodePointerMove={continueDrag} onNodePointerUp={finishDrag}
            onNodeEnter={(id) => setHoveredId(id)}
            onNodeLeave={(id) => setHoveredId((current) => current === id ? null : current)}
            onNodeClick={(id) => setClickedIds((current) => {
              const next = new Set(current);
              if (next.has(id)) next.delete(id); else next.add(id);
              return next;
            })}
            onPathPointPointerDown={startPathPointDrag} onPathPointPointerMove={continuePathPointDrag}
            onPathPointPointerUp={finishPathPointDrag} onPathPointPointerCancel={cancelPathPointDrag}
            onPanPointerDown={startPan} onPanPointerMove={continuePan} onPanPointerUp={finishPan}
            onWorldPointerDown={onWorldPointerDown} onWorldDoubleClick={() => finishPen(false)}
            onWorldPointerMove={(event) => { updateDrawing(event); updatePenCursor(event); updateSelection(event); }}
            onWorldPointerUp={(event) => { finishDrawing(event); finishSelection(event); }}
            onWorldPointerCancel={(pointerId) => { cancelDrawing(pointerId); cancelSelection(pointerId); }}
            onImageError={(id) => setError(`画像を表示できません: ${id}`)} />
          <FileChip fileName={fileName} filePath={filePath} isDirty={isDirty} isBusy={isBusy} canUndo={canUndo} canRedo={canRedo}
            leftPanelOpen={panels.layout.left} onToggleLeftPanel={() => panels.toggle("left")}
            onOpen={() => { void openFile(); }} onSave={() => { void saveFile(); }} onImportSvg={actions.importSvg}
            onUndo={() => stepHistory("undo")} onRedo={() => stepHistory("redo")} />
          {previewFrame && <PreviewStage frame={previewFrame} spacing={design.spacing} onClose={closePreview} closeOnEscape={!isDialogOpen} />}
          <ActionChip zoom={zoom} rightPanelOpen={panels.layout.right} onToggleRightPanel={() => panels.toggle("right")}
            previewing={!!previewFrame} canPreview={selected?.type === "frame"} onTogglePreview={() => setPreviewing(!previewFrame)} />
          {!previewFrame && <FloatingTools drawTool={drawTool} onDrawToolChange={setDrawTool} onImportImage={actions.importImage}
            timelineOpen={panels.layout.timeline} onToggleTimeline={() => panels.toggle("timeline")} recentIcons={recentIcons}
            onPickIcon={(name) => {
              const rect = viewportRef.current?.getBoundingClientRect();
              actions.createIcon(name, rect ? cameraWorldPoint(camera, { x: rect.width / 2, y: rect.height / 2 }) : { x: 80, y: 80 });
              rememberIcon(name);
            }} />}
          {error && <ErrorToast message={error} onClose={() => setError(null)} />}
        </div>
        {panels.layout.timeline && <Timeline node={selected} playback={playback} scrollProgress={scrollProgress} onScrollProgress={setScrollProgress} {...actions.timeline}
          activeAnimationId={activeAnimationId} onSelectAnimation={setActiveAnimationId} onClose={() => panels.toggle("timeline")} />}
      </div>
      {panels.layout.right && <Inspector selected={selected} shownGeometry={shownGeometry} inAutoLayout={inAutoLayout} fontFamilies={embeddedFontFamilies(design.fonts)} selectedCount={selectedIds.length} spacing={spacing} textIcon={textIcon} spacingTokens={design.spacing}
        {...actions.inspector}
        {...overrideEditing?.handlers}
        override={overrideEditing?.editing}
        variables={design.variables ?? []} recentIcons={recentIcons} onUseIcon={rememberIcon}
        themes={design.themes ?? []} inheritedTheme={selected ? inheritedTheme(design, selected.id) : undefined}
        componentName={selectedComponentName} componentNode={selectedComponentNode} components={design.components}
        componentDefinition={selectedDefinition?.variants ? selectedDefinition : undefined}
        onSelectVariant={(values) => { if (selectedId) actions.components.onSetInstanceVariant(selectedId, values); }}
        editingVariant={variantComponent && editingVariant && selectedVariant ? { component: variantComponent, variant: editingVariant, components: design.components,
          overrideActions: (key, base) => actions.components.variantOverrideInspector(variantComponent.id, selectedVariant.values, key, base) } : undefined}
        onCreateComponent={actions.components.onCreateFromSelected}
        onOpenAnimation={(id) => { setActiveAnimationId(id); if (!panels.layout.timeline) panels.toggle("timeline"); }}
        onAddAnimation={() => {
          const id = actions.timeline.onAddAnimation();
          if (!id) return;
          setActiveAnimationId(id);
          if (!panels.layout.timeline) panels.toggle("timeline");
        }}
        onCopyId={(id) => { navigator.clipboard.writeText(id).catch(() => setError("ID をクリップボードにコピーできません")); }}
        onGoToDefinition={() => { setLeftTab("assets"); if (!panels.layout.left) panels.toggle("left"); }}
        onSetOverride={(childId, patch) => { if (selectedId) actions.components.onSetOverride(selectedId, childId, patch); }}
        onResetOverrideVisibility={(childId) => { if (selectedId) actions.components.onResetOverrideVisibility(selectedId, childId); }}
        onResetSlot={(key) => { if (selectedId) actions.components.onResetSlot(selectedId, key); }}
        onOverrideKey={(key) => setOverrideTarget(key && selectedId ? { instanceId: selectedId, key } : null)}
        onDetach={() => actions.components.onDetach()} />}
    </div>
    {confirmation && <Dialog title={confirmation.title} path={confirmation.path}
      cancel={{ label: confirmation.cancelLabel, onSelect: () => confirmation.resolve(false) }}
      primary={{ label: confirmation.confirmLabel, onSelect: () => confirmation.resolve(true) }}>
      <p>{confirmation.body}</p>
    </Dialog>}
    {recoveryStatus.kind !== "none" && <RecoveryDialog status={recoveryStatus} onRestore={restoreRecovery}
      onDiscard={() => { void discardRecovery(); }} />}
    </main>
    </PaletteContext.Provider>
  </ColorResolverContext.Provider>;
}

export default EditorPage;
