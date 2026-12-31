import type { ComponentProps } from "react";

import type { AssetsPanelProps } from "../../src/pages/editor/components/organisms/AssetsPanel/AssetsPanel.tsx";
import type { Canvas } from "../../src/pages/editor/components/organisms/Canvas/Canvas.tsx";

export const noOperation = () => {};

/** AssetsPanel に渡す、空の文書の内容と何もしない操作。変えたい節だけ上書きする。 */
export const assetsPanelProps = {
  components: { components: [], selectedInstance: null, selectedVariant: null, onSelectVariant: noOperation, variantUsage: () => 0, onPlaceInstance: noOperation, onRename: noOperation, onDuplicate: noOperation,
    onRemove: noOperation, onSetSlot: noOperation, onAddProperty: noOperation, onUpdateProperty: () => true, onRemoveProperty: noOperation, onAddVariant: noOperation, onRemoveVariant: noOperation },
  themes: { themes: [], onCreate: noOperation, onRename: noOperation, onRemove: noOperation },
  colors: { palette: [], themes: [], onCreate: noOperation, onImport: noOperation, onRename: noOperation, onRecolor: noOperation, onDuplicate: noOperation, onDelete: noOperation, onSetThemeColor: noOperation },
  spacing: { tokens: [], usages: {}, onCreate: () => null, onRename: noOperation, onValue: noOperation, onRemove: noOperation },
  textStyles: { textStyles: [], variables: [], fontFamilies: [], onCreate: () => null, onDuplicate: () => null, onRemove: noOperation, onChange: noOperation },
  variables: { variables: [], themes: [], fontFamilies: [], onCreate: () => null, onRename: noOperation, onDuplicate: () => null, onRemove: noOperation,
    onSetNumber: noOperation, onSetNumberTheme: noOperation, onSetFont: noOperation },
} satisfies AssetsPanelProps;

/** キャンバスの要素（CanvasNode・CanvasNodes）に渡す、何もしない操作。 */
export const canvasInteraction = {
  onNodePointerDown: noOperation, onResizePointerDown: noOperation, onNodePointerMove: noOperation, onNodePointerUp: noOperation, onImageError: noOperation,
};

/** Canvas に渡す、何も選んでいない等倍の表示と何もしない操作。 */
export const canvasProps = {
  ...canvasInteraction, selectedId: null, zoom: 1, drawTool: "select", drawing: null, pen: null,
  onPanPointerDown: noOperation, onPanPointerMove: noOperation, onPanPointerUp: noOperation, onWorldPointerDown: noOperation, onWorldDoubleClick: noOperation,
  onWorldPointerMove: noOperation, onWorldPointerUp: noOperation, onWorldPointerCancel: noOperation,
} satisfies Omit<ComponentProps<typeof Canvas>, "design">;

/** Inspector に必ず渡す、何もしない操作。省略できる操作は、渡すと欄が増えるので各テストで渡す。 */
export const inspectorHandlers = {
  onRename: noOperation, onGeometry: noOperation, onRotation: noOperation, onSkew: noOperation, onOpacity: noOperation, onBlendMode: noOperation, onGrain: noOperation, onShadows: noOperation, onBlurs: noOperation, onMask: noOperation,
  onTextContent: noOperation, onTextStyle: noOperation, onTextMarkRange: noOperation, onShapeStyle: noOperation, onFrameStyle: noOperation, onFrameLayout: noOperation,
  onSizeConstraint: noOperation, onImageStyle: noOperation, onImageStylePreview: noOperation, onPreviewEnd: noOperation, onPath: noOperation,
  onDuplicate: noOperation, onDelete: noOperation, onReorder: noOperation, onExportFrame: noOperation, exporting: null, onCopyId: noOperation,
  onOpenAnimation: noOperation, onAddAnimation: noOperation, onCreateComponent: noOperation, onGoToDefinition: noOperation, onSetOverride: noOperation, onDetach: noOperation,
};
