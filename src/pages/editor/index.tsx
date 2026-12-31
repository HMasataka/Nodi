import { combineIssue, findNode, findParent, inheritedTheme, isScreenChild } from "@/document/commands/index.ts";
import { documentPages, onPage, topLevelPage } from "@/document/pages.ts";
import { useMemo, useState } from "react";

import { absoluteGeometry } from "@/document/geometry.ts";
import { activeAssets } from "@/document/deletedAssets.ts";
import { cameraWorldPoint } from "@/pages/editor/camera.ts";
import { Canvas } from "@/pages/editor/components/organisms/Canvas";
import { createColorResolver } from "@/document/colorRef.ts";
import { embeddedFontFamilies } from "@/document/fonts.ts";
import { ErrorToast } from "@/pages/editor/components/molecules/ErrorToast";
import { fontFamilyUsage } from "@/document/fonts.ts";
import { instanceChildGeometry } from "@/document/geometry.ts";
import { LayersPanel } from "@/pages/editor/components/organisms/LayersPanel";
import { PreviewStage } from "@/pages/editor/components/organisms/PreviewStage";
import { RecoveryDialog } from "@/pages/editor/components/organisms/RecoveryDialog";
import { resolveForScreen } from "@/rendering/resolveForScreen.ts";
import { selectableIds } from "@/pages/editor/selection";
import { slotAreas } from "@/pages/editor/slots.ts";
import { spacingTokenUsage } from "@/document/spacing.ts";
import { Timeline } from "@/pages/editor/components/organisms/Timeline";
import { useAnimationTriggers } from "@/pages/editor/hooks/useAnimationTriggers.ts";
import { useCanvasInteraction } from "@/pages/editor/hooks/useCanvasInteraction";
import { useEditorActions } from "@/pages/editor/hooks/useEditorActions";
import { useEditorShortcuts } from "@/pages/editor/hooks/useEditorShortcuts";
import { useEmbeddedFonts } from "@/pages/editor/hooks/useEmbeddedFonts.ts";
import { useFontFileDrop } from "@/pages/editor/hooks/useFontFileDrop.ts";
import { usePanelLayout } from "@/pages/editor/hooks/usePanelLayout";
import { usePlayback } from "@/pages/editor/hooks/usePlayback";
import { usePreviewMode } from "@/pages/editor/hooks/usePreviewMode.ts";
import { useRecentIcons } from "@/pages/editor/hooks/useRecentIcons.ts";
import { applyAnimations, applyScrollAnimations } from "@/document/animation.ts";
import { ColorResolverContext, PaletteContext } from "@/pages/editor/colorContext.ts";
import { definitionSlots, findVariant, variantUsage } from "@/document/instances.ts";
import { type EditorSession, useEditorDocument } from "@/pages/editor/hooks/useEditorDocument";
import { Inspector, type OverrideEditing } from "@/pages/editor/components/organisms/Inspector";
import { instanceSource, overriddenElement, selectionSpacing, selectionTextIcon } from "@/pages/editor/selectionDetails.ts";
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
const LEFT_PANEL_TABS: { value: LeftPanelTab; label: string }[] = [{ value: "layers", label: "レイヤー" }, { value: "assets", label: "アセット" }];

// 拡大・縮小のショートカット1回分の倍率。
const ZOOM_STEP = 1.25;

/** 文書に属さない画面の状態。文書を切り替えても残す。 */
function useWorkspaceState() {
  const panels = usePanelLayout();
  const [leftTab, setLeftTab] = useState<LeftPanelTab>("layers");
  const drawToolState = useState<DrawTool>("select");
  const { recentIcons, rememberIcon } = useRecentIcons();
  return { panels, leftTab, setLeftTab, drawToolState, recentIcons, rememberIcon };
}

function EditorPage() {
  const session = useEditorDocument();
  const workspace = useWorkspaceState();
  // 選んだ点や開いている欄など、文書に属する画面の状態は DocumentEditor より下に置く。文書を切り替えると作り直すので、前の文書の状態は残らない。
  return <DocumentEditor key={session.state.documentSessionId} session={session} workspace={workspace} />;
}

type EditorActions = ReturnType<typeof useEditorActions>;

/** 上書きの状態で開いている要素を、ふだんのプロパティで編集するために Inspector に渡す値。 */
function overrideEditingProps(instanceName: string, element: Pick<OverrideEditing, "node" | "override" | "inAutoLayout">,
  { onResetAll, onReset, ...handlers }: ReturnType<EditorActions["components"]["overrideInspector"]>, onBack: () => void) {
  return { ...handlers, override: { ...element, instanceName, onBack, onResetAll, onReset } };
}

type DocumentEditorProps = { session: EditorSession; workspace: ReturnType<typeof useWorkspaceState> };

function DocumentEditor({ session, workspace }: DocumentEditorProps) {
  const { panels, leftTab, setLeftTab, drawToolState, recentIcons, rememberIcon } = workspace;
  const playback = usePlayback();
  const triggers = useAnimationTriggers();
  const [scrollProgress, setScrollProgress] = useState(0);
  // タイムラインで開いているアニメーション。プロパティのアニメーションの行からも切り換える。
  const [activeAnimationId, setActiveAnimationId] = useState<string | null>(null);
  // 上書きの状態で開いているインスタンスと要素。別の要素を選ぶと閉じたものとして扱う。
  const [overrideTarget, setOverrideTarget] = useState<{ instanceId: string; key: string } | null>(null);
  const actions = useEditorActions(session, { playhead: playback.playhead, scrollProgress });
  const { state: { design, pageId, selectedId, selectedIds, selected, selectedVariant, error, filePath, isBusy, isDirty }, editor: { setError, selectVariant }, files, recovery, confirmation, isDialogOpen } = session;
  const { loadedCount, failedIds: failedFontIds } = useEmbeddedFonts(design.fonts, setError);
  // loadedCount は読み込み後に測り直すための依存。
  const pageDesign = useMemo(() => onPage(design, pageId), [design, pageId]);
  const resolvedDesign = useMemo(() => resolveForScreen(pageDesign), [pageDesign, loadedCount]);
  const pages = documentPages(design);
  const shownDesign = applyScrollAnimations(applyAnimations(resolvedDesign, playback.playhead, triggers.triggersOf), scrollProgress);
  const interaction = useCanvasInteraction(session, drawToolState, { resolved: resolvedDesign, shown: shownDesign });
  const selectable = useMemo(() => selectableIds(pageDesign), [pageDesign]);
  const overrideKey = overrideTarget && selected?.type === "instance" && overrideTarget.instanceId === selected.id ? overrideTarget.key : null;
  const slotOutlines = useMemo(() => selected?.type === "instance" ? slotAreas(design, resolvedDesign, new Set([selected.id])).map(({ bounds }) => bounds) : [], [design, resolvedDesign, selected]);
  const overrideBounds = useMemo(() => overrideKey && selectedId ? instanceChildGeometry(resolvedDesign, selectedId, overrideKey) : null, [overrideKey, selectedId, resolvedDesign]);
  const resolvedSelected = selectedId ? findNode(resolvedDesign, selectedId) : undefined;
  const shownGeometry = resolvedSelected ? { x: resolvedSelected.x, y: resolvedSelected.y, width: resolvedSelected.width, height: resolvedSelected.height } : undefined;
  const selectedParent = selectedId ? findParent(design, selectedId) : undefined;
  const click = selectedIds.length === 1 ? resolvedSelected?.interactions?.click : undefined;
  const navigation = click?.type === "navigate" && selectedId ? { from: absoluteGeometry(shownDesign, selectedId), to: absoluteGeometry(shownDesign, click.frameId) } : undefined;
  const inAutoLayout = selectedParent?.type === "frame" && selectedParent.layoutMode !== "none";
  const themes = design.themes ?? [];
  const fontFamilies = embeddedFontFamilies(design.fonts);
  const colorResolver = useMemo(() => createColorResolver(design.palette), [design.palette]);
  const spacingUsages = Object.fromEntries(design.spacing.map((token) => [token.id, spacingTokenUsage(design, token.id)]));
  const fileName = filePath?.split(/[\\/]/).pop() ?? "無題のドキュメント";
  const preview = usePreviewMode(selected);
  const source = selected?.type === "instance" ? instanceSource(design.components, selected) : undefined;
  const variantComponent = selectedVariant ? design.components.find((component) => component.id === selectedVariant.componentId) : undefined;
  const editingVariant = variantComponent && selectedVariant ? findVariant(variantComponent.variants, selectedVariant.values) : undefined;
  const overridden = overrideKey && selected?.type === "instance" && source ? overriddenElement(design.components, selected, source.definition, overrideKey) : undefined;
  const overrideEditing = overridden && selected && overrideKey ? overrideEditingProps(selected.name, overridden,
    actions.components.overrideInspector(selected.id, overrideKey, overridden.node), () => setOverrideTarget(null)) : undefined;
  const spacing = selectionSpacing(design, selectedIds);
  const textIcon = selectionTextIcon(design, selectedIds);
  const combinable = combineIssue(design, selectedIds) === null;
  const { drawTool, setDrawTool, stepHistory, canUndo, canRedo, viewport: { camera, zoom, zoomBy, zoomTo, fitAll, viewportRef } } = interaction;
  useFontFileDrop(viewportRef, actions.fonts.onImport);
  useEditorShortcuts({
    save: () => { void files.save(); },
    open: () => { void files.open(); },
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
    nudge: ({ dx, dy }) => interaction.isDragging() ? true : actions.edit.nudgeSelected(dx, dy),
    reorder: ({ direction }) => { if (selectedId) actions.reorderLayer(selectedId, direction); },
    zoomIn: () => zoomBy(ZOOM_STEP),
    zoomOut: () => zoomBy(1 / ZOOM_STEP),
    zoomReset: () => zoomTo(1),
    zoomFit: fitAll,
    togglePanel: ({ panel }) => panels.toggle(panel),
    togglePreview: preview.toggle,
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
          ? <LayersPanel pages={{ ...actions.pages, pages, pageId, onSelect: (id) => { setDrawTool("select"); actions.pages.onSelect(id); }, onAdd: () => { setDrawTool("select"); actions.pages.onAdd(); } }} nodes={pageDesign.children} selectedId={selectedId} selectedIds={selectedIds}
            onSelect={actions.selectLayer} onReorder={actions.reorderLayer} onToggleVisible={actions.toggleLayerVisible}
            slotsOf={(node) => { const definition = node.type === "instance" ? design.components.find((component) => component.id === node.componentRef) : undefined; return definition ? definitionSlots(definition.node) : []; }}
            onFillSlot={actions.components.onFillSlot} />
          : <AssetsPanel
            components={{ ...actions.components, components: design.components, selectedInstance: selected?.type === "instance" ? selected : null,
              selectedVariant: editingVariant ? selectedVariant : null, onSelectVariant: (componentId, values) => selectVariant({ componentId, values }),
              variantUsage: (componentId, values) => variantUsage(design, componentId, values) }}
            themes={{ ...actions.themes, themes }}
            colors={{ ...actions.palette, palette: activeAssets(design.palette), themes }}
            spacing={{ ...actions.spacingTokens, tokens: design.spacing, usages: spacingUsages }}
            variables={{ ...actions.variables, variables: activeAssets(design.variables), themes, fontFamilies }}
            textStyles={{ ...actions.textStyles, textStyles: design.textStyles ?? [], variables: design.variables ?? [], fontFamilies }}
            fonts={{ ...actions.fonts, fonts: design.fonts ?? [], failedIds: failedFontIds, usage: (family) => fontFamilyUsage(design, family) }} />}
      </div>}
      <div className="editor-center">
        <div className="canvas-stage">
          <Canvas design={shownDesign} slotOutlines={slotOutlines} focusBounds={overrideBounds} navigation={navigation} selectedId={selectedId} selectedIds={selectedIds} spacing={spacing} textIcon={textIcon} zoom={zoom} viewportRef={viewportRef}
            drawTool={drawTool} selectable={selectable} camera={camera} {...interaction.preview} {...interaction.handlers} {...triggers.handlers}
            onImageError={(id) => setError(`画像を表示できません: ${id}`)} />
          <FileChip fileName={fileName} filePath={filePath} isDirty={isDirty} isBusy={isBusy} canUndo={canUndo} canRedo={canRedo}
            leftPanelOpen={panels.layout.left} onToggleLeftPanel={() => panels.toggle("left")}
            onOpen={() => { void files.open(); }} onSave={() => { void files.save(); }} onImportSvg={actions.importSvg}
            onUndo={() => stepHistory("undo")} onRedo={() => stepHistory("redo")} />
          {/* 対象のフレームが替わったら作り直し、そのフレームの幅から始める。 */}
          {preview.frame && <PreviewStage key={preview.frame.id} design={design} frame={preview.frame} onClose={preview.close} closeOnEscape={!isDialogOpen} />}
          <ActionChip zoom={zoom} rightPanelOpen={panels.layout.right} onToggleRightPanel={() => panels.toggle("right")}
            previewing={!!preview.frame} canPreview={preview.canOpen} onTogglePreview={preview.toggle} />
          {!preview.frame && <FloatingTools drawTool={drawTool} onDrawToolChange={setDrawTool} onImportImage={actions.importImage}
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
      {panels.layout.right && <Inspector selected={selected} shownGeometry={shownGeometry} inAutoLayout={inAutoLayout} pinnable={selected && isScreenChild(design, selected.id)} fontFamilies={fontFamilies} fonts={design.fonts} selectedCount={selectedIds.length} combinable={combinable} spacing={spacing} textIcon={textIcon} spacingTokens={design.spacing}
        {...actions.inspector}
        {...overrideEditing}
        variables={design.variables ?? []} textStyles={design.textStyles} recentIcons={recentIcons} onUseIcon={rememberIcon}
        moveToPage={{ pages: pages.filter((page) => page.id !== pageId), move: actions.pages.onMoveSelected }}
        destinations={design.children.filter((node) => node.type === "frame").map((node) => {
          const page = topLevelPage(node) === pageId ? undefined : pages.find(({ id }) => id === topLevelPage(node));
          return { id: node.id, name: page ? `${page.name} / ${node.name}` : node.name };
        })}
        themes={themes} inheritedTheme={selected ? inheritedTheme(design, selected.id) : undefined}
        componentName={source?.definition.name} componentNode={source?.node} components={design.components}
        componentDefinition={source?.definition.variants ? source.definition : undefined}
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
        onRepeat={actions.components.onRepeat} onExpandRepeat={actions.components.onExpandRepeat}
        onDetach={() => actions.components.onDetach()} />}
    </div>
    {confirmation && <Dialog title={confirmation.title} path={confirmation.path}
      cancel={{ label: confirmation.cancelLabel, onSelect: () => confirmation.resolve(false) }}
      primary={{ label: confirmation.confirmLabel, onSelect: () => confirmation.resolve(true) }}>
      <p>{confirmation.body}</p>
    </Dialog>}
    {recovery.status.kind !== "none" && <RecoveryDialog status={recovery.status} onRestore={recovery.restore}
      onDiscard={() => { void recovery.discard(); }} />}
    </main>
    </PaletteContext.Provider>
  </ColorResolverContext.Provider>;
}

export default EditorPage;
