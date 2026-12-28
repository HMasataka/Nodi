import { applyOverride } from "@/document/overrides.ts";
import { countRenderedTextLines } from "@/pages/editor/textIconMeasurement.ts";
import { overrideTargetOf } from "@/pages/editor/components/molecules/InstanceOverrides";
import { Result } from "@praha/byethrow";
import { variantDefinitionNode } from "@/document/instances.ts";
import type { ComponentDefinition, Document, DocumentNode, InstanceNode, InstanceOverride } from "@/document/types.ts";
import { findNode, measureSelectionSpacing, measureTextIconAlignment, type SelectionSpacing, type TextIconAlignment } from "@/document/commands/index.ts";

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

/** 上書きの状態で開いている要素 `key`。定義の要素に、入れ子のインスタンスから受けた値とこのインスタンスの上書きを重ねた値を欄に出す。 */
export function overriddenElement(components: readonly ComponentDefinition[], instance: InstanceNode, source: DocumentNode, key: string): { node: DocumentNode; override?: InstanceOverride; inAutoLayout: boolean } | undefined {
  const target = overrideTargetOf(source, components, key);
  if (!target) return undefined;
  const override = instance.overrides[key];
  return { node: applyOverride(applyOverride(target.node, target.inner), override), override, inAutoLayout: target.inAutoLayout };
}
