import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import { Result } from "@praha/byethrow";
import { applyTextStyle, bindVariable, changeInteractions, type LayoutPositioning, setAnnotation, setBlendMode, setBlurs, setFrameLayout, setFrameStyle, setFrameTheme, setGrain, setIcon, setImageStyle, setLayoutPositioning, setNodeGeometry, setNodeSizeConstraint, setNodeStyle, setOpacity, setPath, setPinnedEdge, setRotation, setShadows, setSkew, setTextContent, setTextMarkRange, setTextStyle, type SizeAxis, type SizeConstraintPatch, toggleFlip } from "@/document/commands/index.ts";
import type { Document, Geometry, ImageStyle, VariableTarget } from "@/document/types";

type NodeEdit = (document: Document, id: string) => Result.Result<Document, Error>;

/** プロパティの編集の操作。`target` は、選択中の要素や上書きなど、編集を当てる先ごとの文書の変え方。当てる先がなければ undefined を返す。 */
export function nodePropertyActions({ applyDocument, previewEdit }: DocumentStore, target: (edit: NodeEdit) => ReturnType<NodeEdit> | undefined) {
  const apply = (edit: NodeEdit) => {
    const result = target(edit);
    if (result) applyDocument(result);
  };
  const change = <T,>(command: (document: Document, id: string, value: T) => ReturnType<NodeEdit>) =>
    (value: T) => apply((document, id) => command(document, id, value));
  return {
    onGeometry: (value: Geometry, shown: Geometry) => apply((document, id) => setNodeGeometry(document, id, value, shown)),
    onRotation: change(setRotation),
    onSkew: change(setSkew),
    onOpacity: change(setOpacity),
    onShadows: change(setShadows),
    onBlurs: change(setBlurs),
    onGrain: change(setGrain),
    onBlendMode: change(setBlendMode),
    onAnnotation: change(setAnnotation),
    onInteractions: change(changeInteractions),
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
    onPinnedEdge: change(setPinnedEdge),
    onSizeConstraint: (axis: SizeAxis, patch: SizeConstraintPatch, shown?: { width: number; height: number }) =>
      apply((document, id) => setNodeSizeConstraint(document, id, axis, patch, shown)),
    onFlip: (axis: "x" | "y") => apply((document, id) => toggleFlip(document, [id], axis)),
    onBindVariable: (variableTarget: VariableTarget, variableId: string | null) => apply((document, id) => bindVariable(document, id, variableTarget, variableId)),
    onApplyTextStyle: change(applyTextStyle),
    onFrameTheme: (theme: string | null) => apply((document, id) => setFrameTheme(document, id, theme)),
  };
}
