import { documentNodes } from "@/document/documentNodes.ts";
import { sameValue } from "@/document/sameValue.ts";
import { applyOverride, documentOverrides, layerOverrides, type OverridePlace } from "@/document/overrides.ts";
import { type ComponentDefinition, type ComponentVariant, type Document, type DocumentNode, type FrameNode, type InstanceNode, type InstanceOverride, newNodeAttributes, type SizeConstraint } from "@/document/types.ts";
import { composeTransform, isSkewed, normalizeRotation, orientationFrom, orientationTransform, skewAttributes } from "@/document/transform.ts";
import { OVERRIDE_PATH_SEPARATOR, overrideTarget, scopedOverrides } from "@/document/overridePath.ts";
import { repeatCells, rowVariant } from "@/document/repeat.ts";

type Slots = Record<string, DocumentNode[]>;

/**
 * 選んだ組み合わせ。選んでいなければ最初の組み合わせ。
 * 組み合わせを持たないとき、または無い組み合わせを選んでいるときは undefined。
 */
export function findVariant<V extends { values: Record<string, string> }>(variants: readonly V[] | undefined, selection: Record<string, string> | undefined): V | undefined {
  if (selection === undefined) return variants?.[0];
  return variants?.find((variant) => sameValue(variant.values, selection));
}

/** 属性の値の組み合わせをすべて並べる（属性の並びの順）。 */
export function allCombinations(properties: readonly { name: string; values: readonly string[] }[]): Record<string, string>[] {
  return properties.reduce<Record<string, string>[]>((combinations, property) =>
    combinations.flatMap((combination) => property.values.map((value) => ({ ...combination, [property.name]: value }))), [{}]);
}

/** エラーの文で組み合わせを示す書き方（例 `theme=Dark, size=Regular`）。画面に出す名前は `variantLabel`。 */
export function variantValuesText(values: Record<string, string>): string {
  return Object.entries(values).map(([key, value]) => `${key}=${value}`).join(", ");
}

/** 組み合わせの値を、属性の並びの順に「 / 」でつないだ名前（例 `Dark / Regular`）。 */
export function variantLabel(properties: readonly { name: string }[] | undefined, values: Record<string, string>): string {
  return (properties ?? []).map((property) => values[property.name]).join(" / ");
}

/**
 * 選んだ組み合わせの差分を当てた定義のツリー。上書きの欄に出す定義の値に使う。
 * 入れ子のインスタンスの中を指す差分は、その中を解決しないと当てられないので、ここでは当てない。
 */
export function variantDefinitionNode(definition: ComponentDefinition, selection: Record<string, string> | undefined): DocumentNode {
  const overrides = findVariant(definition.variants, selection)?.overrides;
  if (!overrides || Object.keys(overrides).length === 0) return definition.node;
  const visit = (node: DocumentNode): DocumentNode => {
    const applied = applyOverride(node, overrides[node.id]);
    return applied.type === "frame" ? { ...applied, children: applied.children.map(visit) } : applied;
  };
  return visit(definition.node);
}

/** 組み合わせで描いたときの定義のルートの寸法（差分がルートの幅・高さを変えていればその値）。 */
export function variantSize(component: ComponentDefinition, variant: ComponentVariant | undefined): { width: number; height: number } {
  const root = variant?.overrides[component.node.id];
  return { width: typeof root?.width === "number" ? root.width : component.node.width, height: typeof root?.height === "number" ? root.height : component.node.height };
}

/** インスタンスが選んだ組み合わせが定義になければ、その理由を返す。選んでいないときと、定義がないときは確かめない。 */
export function variantSelectionIssue(definition: { id: string; variants?: readonly { values: Record<string, string> }[] } | undefined, selection: Record<string, string> | undefined): string | null {
  if (!definition || selection === undefined) return null;
  if (definition.variants === undefined) return `組み合わせを持たないコンポーネントです: ${definition.id}`;
  return findVariant(definition.variants, selection) ? null : `組み合わせが見つかりません: ${variantValuesText(selection)}`;
}

/** フレームの繰り返しを、行の値を上書きに持つインスタンスとして並べる。 */
export function repeatedInstances(frame: FrameNode, document: Document): InstanceNode[] {
  const { repeat } = frame;
  const component = repeat && document.components.find((item) => item.id === repeat.componentRef);
  if (!repeat || !component) return [];
  const cells = repeatCells<DocumentNode>(repeat, (ref) => document.components.find((item) => item.id === ref)?.node);
  const overrides = repeat.rows.map((): Record<string, InstanceOverride> => ({}));
  for (const { row, key, override } of cells) overrides[row][key] = layerOverrides(overrides[row][key], override);
  return repeat.rows.map((row, index) => {
    const variant = rowVariant(repeat, row);
    return { ...newNodeAttributes(), id: `${frame.id}${OVERRIDE_PATH_SEPARATOR}${index + 1}`, name: `${component.name} ${index + 1}`, type: "instance", componentRef: component.id,
      overrides: overrides[index], ...(variant ? { variant } : {}), x: 0, y: 0, ...variantSize(component, findVariant(component.variants, variant)) };
  });
}

/** 上書きが、コンポーネント `componentId` の入れ子のインスタンスに選んだ組み合わせ。選んでいなければ undefined。 */
export function overriddenVariant(document: Document, componentId: string, override: InstanceOverride, { definition, key }: OverridePlace): Record<string, string> | undefined {
  if (override.variant === undefined || !definition) return undefined;
  const target = overrideTarget(definition, key, (ref) => document.components.find((component) => component.id === ref)?.node);
  return target?.type === "instance" && target.componentRef === componentId ? override.variant as Record<string, string> : undefined;
}

/** その組み合わせを使っている箇所の数。インスタンス（組み合わせを選ばずに最初の組み合わせで描いているものを含む）と、入れ子のインスタンスの組み合わせを選んだ上書き・組み合わせの差分を数える。 */
export function variantUsage(document: Document, componentId: string, values: Record<string, string>): number {
  const definition = document.components.find((component) => component.id === componentId);
  const target = findVariant(definition?.variants, values);
  if (!definition || !target) return 0;
  const instances = documentNodes(document).flatMap((node) => node.type === "frame" ? repeatedInstances(node, document) : [node]).filter((node) =>
    node.type === "instance" && node.componentRef === componentId && findVariant(definition.variants, node.variant) === target);
  const selections = documentOverrides(document).filter(({ override, ...place }) => {
    const selected = overriddenVariant(document, componentId, override, place);
    return selected && findVariant(definition.variants, selected) === target;
  });
  return instances.length + selections.length;
}

// 組み合わせの差分にインスタンスの上書きを重ねる（同じ子の同じ属性はインスタンスを優先する）。
function withVariant(variant: ComponentVariant | undefined, overrides: Record<string, InstanceOverride>): Record<string, InstanceOverride> {
  if (!variant || Object.keys(variant.overrides).length === 0) return overrides;
  const merged = { ...variant.overrides };
  for (const [key, value] of Object.entries(overrides)) merged[key] = layerOverrides(merged[key], value);
  return merged;
}

// 外側の上書き・slot のうち `instanceId/…` を内側のインスタンスから見たキーに直し、内側の指定に重ねる（同じ子・slot は外側を優先する）。
function mergeInner(base: InstanceNode, overrides?: Record<string, InstanceOverride>, slots?: Slots): InstanceNode {
  const outerOverrides = overrides ? scopedOverrides(overrides, base.id) : {};
  const outerSlots = slots ? scopedOverrides(slots, base.id) : {};
  if (Object.keys(outerOverrides).length === 0 && Object.keys(outerSlots).length === 0) return base;
  const merged = { ...base.overrides };
  for (const [key, value] of Object.entries(outerOverrides)) merged[key] = layerOverrides(merged[key], value);
  return { ...base, overrides: merged, slots: { ...base.slots, ...outerSlots } };
}

/** プレビューで切り替えた状態。キーは `resolveDocumentInstances` が付けるインスタンスの ID、値は組み合わせ。 */
export type SwitchedVariants = ReadonlyMap<string, Record<string, string>>;

/** たどっているインスタンス。`path` はその ID を外側から並べたもの。渡すと、並んだ同じコンポーネントの中の要素を区別できる ID を付ける。 */
interface InstanceScope { path: string; switched: SwitchedVariants }

interface Resolving { document: Document; stack: Set<string>; scope?: InstanceScope }

/** インスタンスの中の要素の ID から、そのインスタンスの ID を求める。インスタンス自身の ID を渡すと、そのまま返す。 */
export function enclosingInstanceId(id: string): string {
  return id.slice(0, id.lastIndexOf(OVERRIDE_PATH_SEPARATOR) + 1);
}

function resolveNode(node: DocumentNode, resolving: Resolving, overrides?: Record<string, InstanceOverride>, slots?: Slots): DocumentNode {
  const base = overrides ? applyOverride(node, overrides[node.id]) : node;
  if (base.type === "instance") return resolveInstance(mergeInner(base, overrides, slots), resolving);
  const id = `${resolving.scope?.path ?? ""}${base.id}`;
  if (base.type !== "frame") return id === base.id ? base : { ...base, id };
  // slot のフレームは、インスタンスが中身を差し替えていればその中身を子にする。中身は定義の外のものなので、定義の上書きは掛けない。
  const replaced = base.slot ? slots?.[base.id] : undefined;
  const children = replaced
    ? replaced.map((child) => resolveNode(child, { ...resolving, stack: new Set() }))
    : [...base.children.map((child) => resolveNode(child, resolving, overrides, slots)), ...repeatedInstances(base, resolving.document).map((row) => resolveNode(row, resolving))];
  const { repeat: _expanded, ...frame } = base;
  return { ...frame, id, children };
}

function resolveInstance(instance: InstanceNode, { document, stack, scope }: Resolving): DocumentNode {
  const definition = document.components.find((component) => component.id === instance.componentRef);
  // 不正な参照・循環参照は読み込み時に拒否される。ここでは未解決のまま返して再帰を止める。
  if (!definition || stack.has(instance.componentRef)) return instance;
  const nextStack = new Set(stack);
  nextStack.add(instance.componentRef);
  const inner = scope && { ...scope, path: `${scope.path}${instance.id}${OVERRIDE_PATH_SEPARATOR}` };
  const variant = (inner && inner.switched.get(inner.path)) ?? instance.variant;
  const overrides = withVariant(findVariant(definition.variants, variant), instance.overrides);
  const resolved = resolveNode(definition.node, { document, stack: nextStack, scope: inner }, overrides, instance.slots);
  return placeInstance(resolved, inner ? { ...instance, id: inner.path } : instance);
}

/**
 * 解決した定義のルートを、インスタンスとして置いた形にする。
 * ID・名前・位置・寸法・表示・親の中での置き方（自由配置・画面への固定）はインスタンス自身の値を使う。
 * 向きと見た目は、定義のルートをインスタンスの中に入れて描いたのと同じ結果になるよう重ねる。インスタンスの既定値（回転 0、不透明度 1、影なし、ぼかし 0）では定義のルートのままになる。
 */
function placeInstance(resolved: DocumentNode, instance: InstanceNode): DocumentNode {
  const { flipX: _flipX, flipY: _flipY, skewX: _skewX, skewY: _skewY, layoutPositioning: _layoutPositioning, pinnedEdge: _pinnedEdge, ...base } = resolved;
  const mirroredX = Boolean(resolved.flipX) !== Boolean(instance.flipX);
  const flipY = Boolean(resolved.flipY) !== Boolean(instance.flipY);
  // 片方の軸だけ裏返すと、内側の回転は逆向きに見える（両方の軸を裏返すのは 180° 回転と同じなので向きは変わらない）。
  const mirrored = Boolean(instance.flipX) !== Boolean(instance.flipY);
  const turned = { rotation: normalizeRotation(instance.rotation + (mirrored ? -resolved.rotation : resolved.rotation)), skewX: 0, skewY: 0, flipX: mirroredX };
  const { rotation, skewX, skewY, flipX } = !isSkewed(instance) && !isSkewed(resolved) ? turned
    : orientationFrom(composeTransform(orientationTransform(instance), orientationTransform(resolved)),
      { ...turned, flipY, skewX: (instance.skewX ?? 0) + (resolved.skewX ?? 0), skewY: (instance.skewY ?? 0) + (resolved.skewY ?? 0) });
  const interactions = { ...resolved.interactions, ...instance.interactions };
  return {
    ...base,
    id: instance.id, name: instance.name, x: instance.x, y: instance.y, width: instance.width, height: instance.height, visible: instance.visible,
    rotation, ...skewAttributes(skewX, skewY),
    opacity: instance.opacity * resolved.opacity,
    // インスタンスの影を前に置き、定義の影より上に描く。
    shadows: [...instance.shadows, ...resolved.shadows],
    // ガウスぼかしを2回掛けると、標準偏差は二乗和の平方根になる。
    blur: Math.hypot(instance.blur, resolved.blur),
    animations: [...resolved.animations, ...instance.animations],
    // 作成時の既定（固定）のままなら、定義のルートの大きさの決め方（内容に合わせるなど）に従う。
    widthConstraint: isPlainFixed(instance.widthConstraint) ? resolved.widthConstraint : instance.widthConstraint,
    heightConstraint: isPlainFixed(instance.heightConstraint) ? resolved.heightConstraint : instance.heightConstraint,
    ...(instance.layoutPositioning ? { layoutPositioning: instance.layoutPositioning } : {}),
    // どちらにも混ぜ方があれば、インスタンス自身の指定を使う（なければ base に定義のルートの指定が残る）。
    ...(instance.blendMode ? { blendMode: instance.blendMode } : {}),
    ...(instance.grain ? { grain: instance.grain } : {}),
    ...(instance.pinnedEdge ? { pinnedEdge: instance.pinnedEdge } : {}),
    ...(flipX ? { flipX: true as const } : {}), ...(flipY ? { flipY: true as const } : {}),
    // インスタンス自身の注記があればそれを、なければ定義のルートの注記を使う。
    ...(instance.annotation !== undefined ? { annotation: instance.annotation } : {}),
    // きっかけごとに、インスタンス自身の指定を定義のルートの指定より優先する。
    ...(Object.keys(interactions).length > 0 ? { interactions } : {}),
  };
}

function isPlainFixed(constraint: SizeConstraint): boolean {
  return constraint.mode === "fixed" && constraint.min === undefined && constraint.max === undefined;
}

/**
 * 単一のインスタンスを定義ツリーへ解決したノードを返す。切り離しなどに使う。
 */
export function resolveInstanceNode(instance: InstanceNode, document: Document): DocumentNode {
  return resolveInstance(instance, { document, stack: new Set() });
}

/**
 * 文書内のインスタンスを定義ツリーへ解決した文書を返す。入力の文書は変更しない。
 * 解決は編集画面（SVG）と PNG 書き出し（Canvas）が共用する。
 * プレビューでは `switched` を渡す。切り替えた状態で解決し、インスタンスの ID を「外側のインスタンスの ID/…/ID/」に、その中の要素の ID をそれに続く形にする。
 */
export function resolveDocumentInstances(document: Document, switched?: SwitchedVariants): Document {
  const scope = switched && { path: "", switched };
  return { ...document, children: document.children.map((child) => resolveNode(child, { document, stack: new Set(), scope })) };
}

/** 定義の中の slot のフレーム（定義のルートと入れ子のインスタンスの中は含めない）。キーは slot のフレームの ID。 */
export function definitionSlots(definition: DocumentNode): { key: string; name: string }[] {
  const slots: { key: string; name: string }[] = [];
  const visit = (node: DocumentNode, root: boolean) => {
    if (node.type !== "frame") return;
    if (node.slot && !root) slots.push({ key: node.id, name: node.name });
    node.children.forEach((child) => visit(child, false));
  };
  visit(definition, true);
  return slots;
}

/** 定義の中のフレーム（ルートを除く）を、深さとともに木の順に並べる。 */
export function definitionFrames(node: DocumentNode, depth = 0): { node: Extract<DocumentNode, { type: "frame" }>; depth: number }[] {
  if (node.type !== "frame") return [];
  return [...(depth > 0 ? [{ node, depth }] : []), ...node.children.flatMap((child) => definitionFrames(child, depth + 1))];
}
