import { countRenderedTextLines } from "@/pages/editor/textIconMeasurement.ts";
import { overrideTargetOf } from "@/pages/editor/components/molecules/InstanceOverrides";
import { Result } from "@praha/byethrow";
import { applyOverride, layerOverrides } from "@/document/overrides.ts";
import type { ComponentDefinition, Document, DocumentNode, InstanceNode, InstanceOverride } from "@/document/types.ts";
import { findNode, measureSelectionSpacing, measureTextIconAlignment, type SelectionSpacing, type TextIconAlignment } from "@/document/commands/index.ts";
import { findVariant, variantDefinitionNode } from "@/document/instances.ts";

/** 3 つ以上を選んでいるときの、縦横の間隔。測れなければその理由。 */
export function selectionSpacing(design: Document, selectedIds: string[]): { x?: SelectionSpacing; y?: SelectionSpacing; error?: string } | undefined {
  if (selectedIds.length < 3) return undefined;
  const x = measureSelectionSpacing(design, selectedIds, "x");
  if (Result.isFailure(x)) return { error: x.error.message };
  const y = measureSelectionSpacing(design, selectedIds, "y");
  if (Result.isFailure(y)) return { error: y.error.message };
  return { x: x.value, y: y.value };
}

/** テキストを含む 2 つを選んでいるときの、文字とアイコンのずれ。測れなければその理由。 */
export function selectionTextIcon(design: Document, selectedIds: string[]): { measurement?: TextIconAlignment; error?: string } | undefined {
  if (selectedIds.length !== 2 || !selectedIds.some((id) => findNode(design, id)?.type === "text")) return undefined;
  const measured = measureTextIconAlignment(design, selectedIds, countRenderedTextLines);
  return Result.isFailure(measured) ? { error: measured.error.message } : { measurement: measured.value };
}

/** インスタンスの参照元の定義と、選んだ組み合わせの差分を当てた定義の要素。上書きの欄にはこの要素の値を出す。 */
export function instanceSource(components: readonly ComponentDefinition[], instance: InstanceNode): { definition: ComponentDefinition; node: DocumentNode } | undefined {
  const definition = components.find((component) => component.id === instance.componentRef);
  return definition && { definition, node: variantDefinitionNode(definition, instance.variant) };
}

/** 上書きの状態で開いている要素 `key`。組み合わせの差分・入れ子のインスタンス・このインスタンスの上書きを、描画と同じく重ねてから定義の要素に当てた値を欄に出す。 */
export function overriddenElement(components: readonly ComponentDefinition[], instance: InstanceNode, definition: ComponentDefinition, key: string): { node: DocumentNode; override?: InstanceOverride; inAutoLayout: boolean } | undefined {
  const target = overrideTargetOf(definition.node, components, key, findVariant(definition.variants, instance.variant)?.overrides);
  if (!target) return undefined;
  const override = instance.overrides[key];
  return { node: applyOverride(target.node, layerOverrides(target.inner, override)), override, inAutoLayout: target.inAutoLayout };
}
