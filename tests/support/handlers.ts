import type { AssetsPanelProps } from "../../src/pages/editor/components/organisms/AssetsPanel/AssetsPanel.tsx";

export const noOperation = () => {};

/** AssetsPanel に渡す、空の文書の内容と何もしない操作。変えたい節だけ上書きする。 */
export const assetsPanelProps = {
  components: { components: [], highlightedId: null, selectedVariant: null, onSelectVariant: noOperation, variantUsage: () => 0, onPlaceInstance: noOperation, onRename: noOperation, onDuplicate: noOperation,
    onRemove: noOperation, onSetSlot: noOperation, onAddProperty: noOperation, onUpdateProperty: noOperation, onRemoveProperty: noOperation, onAddVariant: noOperation, onRemoveVariant: noOperation },
  themes: { themes: [], onCreate: noOperation, onRename: noOperation, onRemove: noOperation },
  colors: { palette: [], themes: [], onCreate: noOperation, onImport: noOperation, onRename: noOperation, onRecolor: noOperation, onDuplicate: noOperation, onDelete: noOperation, onSetThemeColor: noOperation },
  spacing: { tokens: [], usages: {}, onCreate: noOperation, onRename: noOperation, onValue: noOperation, onRemove: noOperation },
  variables: { variables: [], themes: [], fontFamilies: [], onCreate: noOperation, onRename: noOperation, onDuplicate: noOperation, onRemove: noOperation,
    onSetNumber: noOperation, onSetNumberTheme: noOperation, onSetFont: noOperation },
} satisfies AssetsPanelProps;

/** キャンバスの要素（CanvasNode・CanvasNodes）に渡す、何もしない操作。 */
export const canvasInteraction = {
  onNodePointerDown: noOperation, onResizePointerDown: noOperation, onNodePointerMove: noOperation, onNodePointerUp: noOperation, onImageError: noOperation,
};

/** Inspector に必ず渡す、何もしない操作。省略できる操作は、渡すと欄が増えるので各テストで渡す。 */
export const inspectorHandlers = {
  onRename: noOperation, onGeometry: noOperation, onRotation: noOperation, onOpacity: noOperation, onShadows: noOperation, onBlur: noOperation, onMask: noOperation,
  onTextContent: noOperation, onTextStyle: noOperation, onTextMarkRange: noOperation, onShapeStyle: noOperation, onFrameStyle: noOperation, onFrameLayout: noOperation,
  onSizeConstraint: noOperation, onImageStyle: noOperation, onImageStylePreview: noOperation, onPreviewEnd: noOperation, onPath: noOperation,
  onDuplicate: noOperation, onDelete: noOperation, onReorder: noOperation, onExportFrame: noOperation, isExporting: false, onCopyId: noOperation,
  onOpenAnimation: noOperation, onAddAnimation: noOperation, onCreateComponent: noOperation, onGoToDefinition: noOperation, onSetOverride: noOperation, onDetach: noOperation,
};
