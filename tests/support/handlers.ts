export const noOperation = () => {};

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
