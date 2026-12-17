import { Result } from "@praha/byethrow";

import { mapChildGroups } from "@/document/childGroups.ts";
import { toPadding } from "@/document/padding.ts";
import { validateName } from "@/document/commands/validation.ts";
import { collectNodes, findNode, updateNode } from "@/document/commands/tree.ts";
import type { Document, DocumentNode, InstanceNode, InstanceOverride } from "@/document/types.ts";
import { findVariant, resolveInstanceNode } from "@/document/instances.ts";
import { mergeOverrides, overrideDiff, type OverrideValidator, removeOverridePath } from "@/document/overrides.ts";
import { overrideTarget, pointsToDefinitionRoot } from "@/document/overridePath.ts";

export interface CreateInstanceInput {
  componentRef: string;
  name?: string;
  parentId?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  /** 選ぶ組み合わせ。省くと定義の最初の組み合わせで描く。 */
  variant?: Record<string, string>;
}

export function createInstance(document: Document, input: CreateInstanceInput): Result.Result<{ document: Document; node: InstanceNode }, Error> {
  const definition = document.components.find((component) => component.id === input.componentRef);
  if (!definition) return Result.fail(new Error(`コンポーネント定義が見つかりません: ${input.componentRef}`));
  const parent = input.parentId === undefined ? undefined : findNode(document, input.parentId);
  if (input.parentId !== undefined && parent?.type !== "frame") {
    return Result.fail(new Error(`親フレームが見つかりません: ${input.parentId}`));
  }
  if (input.variant !== undefined && !definition.variants) return Result.fail(new Error(`組み合わせを持たないコンポーネントです: ${definition.id}`));
  const variant = findVariant(definition.variants, input.variant);
  if (input.variant !== undefined && !variant) return Result.fail(new Error(`組み合わせが見つかりません: ${Object.entries(input.variant).map(([key, value]) => `${key}=${value}`).join(", ")}`));
  // 寸法を省くと、選んだ組み合わせで描いたときの定義のルートの寸法を使う。
  const root = variant?.overrides[definition.node.id];
  const width = input.width ?? (typeof root?.width === "number" ? root.width : definition.node.width);
  const height = input.height ?? (typeof root?.height === "number" ? root.height : definition.node.height);
  if (![input.x, input.y, width, height].every(Number.isFinite)) {
    return Result.fail(new Error("座標とサイズは有限の数値で指定してください"));
  }
  if (width <= 0 || height <= 0) return Result.fail(new Error("幅と高さは正の有限の数値で指定してください"));

  const name = input.name ?? definition.name;
  const nameResult = validateName(name);
  if (Result.isFailure(nameResult)) return nameResult;

  const ids = new Set(collectNodes(document.children).map((node) => node.id));
  let id: string;
  do {
    id = `nd_${crypto.randomUUID()}`;
  } while (ids.has(id));

  const node: InstanceNode = {
    id, name, type: "instance", componentRef: input.componentRef, overrides: {}, ...(input.variant === undefined ? {} : { variant: { ...variant!.values } }),
    x: input.x, y: input.y, width, height, rotation: 0, visible: true, opacity: 1, shadows: [], blur: 0,
    widthConstraint: { mode: "fixed" }, heightConstraint: { mode: "fixed" }, animations: [],
  };

  if (parent === undefined) {
    return Result.succeed({ document: { ...document, children: [...document.children, node] }, node });
  }
  const updated = updateNode(document, parent.id, (current) =>
    current.type === "frame" ? { ...current, children: [...current.children, node] } : current,
  );
  if (Result.isFailure(updated)) return updated;
  return Result.succeed({ document: updated.value, node });
}

/** 上書きの指定。要素と同じ形の部分的な差分で、余白は全辺共通の数値でも受け取る（4辺にそろえて持つ）。 */
export type InstanceOverridePatch = InstanceOverride;

/**
 * 定義のツリー `definition` の子 `childId` を探す。インスタンスの上書きは定義のルートを指せない（ルートはインスタンス自身の属性で決める）が、
 * コンポーネントの組み合わせの差分はルートも指せる（`allowRoot`）。
 */
function overrideTargetIn(document: Document, definition: DocumentNode, childId: string, allowRoot: boolean): Result.Result<DocumentNode, Error> {
  const definitionOf = (ref: string) => document.components.find((component) => component.id === ref)?.node;
  const target = overrideTarget(definition, childId, definitionOf);
  if (!target) return Result.fail(new Error(`オーバーライド対象が見つかりません: ${childId}`));
  if (!allowRoot && pointsToDefinitionRoot(definition, childId, definitionOf)) return Result.fail(new Error(`定義のルートは上書きできません。インスタンス自身の属性を変えてください: ${childId}`));
  return Result.succeed(target);
}

function checked(document: Document, target: DocumentNode, override: InstanceOverride, validate: OverrideValidator): Result.Result<InstanceOverride, Error> {
  const issues = validate(document, target, override);
  if (issues.length === 0) return Result.succeed(override);
  return Result.fail(new Error(issues.map((issue) => issue.path.length === 0 ? issue.message : `${issue.path.join(".")}: ${issue.message}`).join("\n")));
}

/**
 * 定義のツリー `definition` の子 `childId` の上書き `current` に、差分 `input` を同じ重ね方で重ねて返す。
 * 重ねた結果が要素として正しくなければ（`validate` が問題を返せば）失敗にする。インスタンスの上書きとコンポーネントの組み合わせの差分で共用する。
 */
export function overridePatch(document: Document, definition: DocumentNode, childId: string, current: InstanceOverride | undefined, input: InstanceOverridePatch,
  validate: OverrideValidator, { allowRoot = false }: { allowRoot?: boolean } = {}): Result.Result<InstanceOverride, Error> {
  if (typeof input !== "object" || input === null || Array.isArray(input) || Object.keys(input).length === 0) return Result.fail(new Error("変更する属性を指定してください"));
  const target = overrideTargetIn(document, definition, childId, allowRoot);
  if (Result.isFailure(target)) return target;
  const normalized = typeof input.padding === "number" ? { ...input, padding: toPadding(input.padding) ?? input.padding } : input;
  return checked(document, target.value, mergeOverrides(current ?? {}, normalized), validate);
}

/**
 * 上書きの map から子 `childId` の上書きを外す。`paths`（`.` 区切りの属性パス。例：`style.stroke.color`）を渡すとその属性だけを外し、
 * ほかの上書きは残す（残りがなければ子ごと外す）。上書きしていない属性を指すとエラーにする。
 */
export function withoutOverride(document: Document, definition: DocumentNode, overrides: Record<string, InstanceOverride>, childId: string, validate: OverrideValidator,
  paths?: string[], { allowRoot = false }: { allowRoot?: boolean } = {}): Result.Result<Record<string, InstanceOverride>, Error> {
  if (!(childId in overrides)) return Result.fail(new Error(`オーバーライドがありません: ${childId}`));
  const { [childId]: current, ...rest } = overrides;
  if (!paths) return Result.succeed(rest);
  let next: InstanceOverride = current;
  for (const path of paths) {
    const removed = removeOverridePath(next, path);
    if (!removed) return Result.fail(new Error(`上書きしていない属性です: ${path}`));
    next = removed;
  }
  if (Object.keys(next).length === 0) return Result.succeed(rest);
  const target = overrideTargetIn(document, definition, childId, allowRoot);
  if (Result.isFailure(target)) return target;
  const value = checked(document, target.value, next, validate);
  return Result.isFailure(value) ? value : Result.succeed({ ...rest, [childId]: value.value });
}

function instanceAndDefinition(document: Document, instanceId: string): Result.Result<{ instance: InstanceNode; definition: DocumentNode }, Error> {
  const instance = findNode(document, instanceId);
  if (!instance || instance.type !== "instance") return Result.fail(new Error(`インスタンスが見つかりません: ${instanceId}`));
  const definition = document.components.find((component) => component.id === instance.componentRef);
  if (!definition) return Result.fail(new Error(`コンポーネント定義が見つかりません: ${instance.componentRef}`));
  return Result.succeed({ instance, definition: definition.node });
}

/**
 * インスタンスの子に上書きを重ねる。`patch` は指した要素と同じ形の部分的な差分で、今の上書きに同じ重ね方で重ねる。
 * 重ねた結果が要素として正しくなければ（`validate` が問題を返せば）何も変えない。
 */
export function setInstanceOverride(document: Document, instanceId: string, childId: string, patch: InstanceOverridePatch, validate: OverrideValidator): Result.Result<Document, Error> {
  const found = instanceAndDefinition(document, instanceId);
  if (Result.isFailure(found)) return found;
  const { instance, definition } = found.value;
  const value = overridePatch(document, definition, childId, instance.overrides[childId], patch, validate);
  if (Result.isFailure(value)) return value;
  const overrides = { ...instance.overrides, [childId]: value.value };
  return updateNode(document, instanceId, (node) => node.type === "instance" ? { ...node, overrides } : node);
}

/**
 * 要素 `base` をふだんの編集コマンド `edit` で変えた結果を、上書きの差分にする。`base` は定義の要素に上書きを重ねた、欄に出している要素。
 * `base` だけを置いた作業用の文書で `edit` を動かすので、ふだんのプロパティと同じ検証と値の決め方が上書きにも効く。何も変わらなければ空の差分を返す。
 */
export function overridePatchFromEdit(document: Document, base: DocumentNode, edit: (scratch: Document, id: string) => Result.Result<Document, Error>): Result.Result<InstanceOverride, Error> {
  // フレームの子は上書きの対象ではないので、作業用の文書には置かない（同じ ID を持つ子を探し違えないため）。
  const scratchNode: DocumentNode = base.type === "frame" ? { ...base, children: [] } : base;
  const edited = edit({ ...document, children: [scratchNode] }, base.id);
  if (Result.isFailure(edited)) return edited;
  const after = edited.value.children.find((node) => node.id === base.id);
  if (!after) return Result.fail(new Error(`要素が見つかりません: ${base.id}`));
  return overrideDiff(scratchNode, after);
}

/** インスタンスの子 `childId` を、ふだんの編集コマンド `edit` で `base` を変えたものとして上書きする。何も変わらなければ文書をそのまま返す。 */
export function editInstanceOverride(document: Document, instanceId: string, childId: string, base: DocumentNode,
  edit: (scratch: Document, id: string) => Result.Result<Document, Error>, validate: OverrideValidator): Result.Result<Document, Error> {
  const patch = overridePatchFromEdit(document, base, edit);
  if (Result.isFailure(patch)) return patch;
  if (Object.keys(patch.value).length === 0) return Result.succeed(document);
  return setInstanceOverride(document, instanceId, childId, patch.value, validate);
}

/** 子の上書きを外す。`paths` を渡すとその属性だけを外し、ほかの上書きは残す。 */
export function resetInstanceOverride(document: Document, instanceId: string, childId: string, validate: OverrideValidator, paths?: string[]): Result.Result<Document, Error> {
  const found = instanceAndDefinition(document, instanceId);
  if (Result.isFailure(found)) return found;
  const { instance, definition } = found.value;
  const overrides = withoutOverride(document, definition, instance.overrides, childId, validate, paths);
  if (Result.isFailure(overrides)) return overrides;
  return updateNode(document, instanceId, (node) => node.type === "instance" ? { ...node, overrides: overrides.value } : node);
}

function copyTree(node: DocumentNode, used: Set<string>): DocumentNode {
  let id: string;
  do {
    id = `nd_${crypto.randomUUID()}`;
  } while (used.has(id));
  used.add(id);
  if (node.type === "frame") return { ...node, id, children: node.children.map((child) => copyTree(child, used)) };
  return { ...node, id };
}

export function detachInstance(document: Document, instanceId: string): Result.Result<{ document: Document; node: DocumentNode }, Error> {
  const instance = findNode(document, instanceId);
  if (!instance || instance.type !== "instance") return Result.fail(new Error(`インスタンスが見つかりません: ${instanceId}`));
  const resolved = resolveInstanceNode(instance, document);
  if (resolved.type === "instance") return Result.fail(new Error("インスタンスを解決できません"));
  const used = new Set(collectNodes(document.children).map((node) => node.id));
  const detached = copyTree(resolved, used);
  const updated = updateNode(document, instanceId, () => detached);
  if (Result.isFailure(updated)) return updated;
  return Result.succeed({ document: updated.value, node: detached });
}

// 定義のツリーの中の要素を更新する。見つからなければ undefined。
function updateDefinitionNode(node: DocumentNode, id: string, update: (node: DocumentNode) => DocumentNode): DocumentNode | undefined {
  if (node.id === id) return update(node);
  if (node.type !== "frame") return undefined;
  for (const [index, child] of node.children.entries()) {
    const updated = updateDefinitionNode(child, id, update);
    if (updated) return { ...node, children: node.children.map((item, position) => position === index ? updated : item) };
  }
  return undefined;
}

// slot でなくなったフレームを指す差し替えを、文書と定義のすべてのインスタンスから外す（取り残さない）。
function pruneSlots(document: Document): Document {
  const definitionOf = (ref: string) => document.components.find((component) => component.id === ref)?.node;
  const prune = (node: DocumentNode): DocumentNode => {
    const pruned = mapChildGroups(node, (nodes) => nodes.map(prune));
    if (pruned.type !== "instance" || !pruned.slots) return pruned;
    const definition = definitionOf(pruned.componentRef);
    const entries = Object.entries(pruned.slots).filter(([key]) => {
      const target = definition ? overrideTarget(definition, key, definitionOf) : undefined;
      return target?.type === "frame" && target.slot === true;
    });
    if (entries.length === Object.keys(pruned.slots).length) return pruned;
    const { slots: _removed, ...rest } = pruned;
    return entries.length === 0 ? rest : { ...rest, slots: Object.fromEntries(entries) };
  };
  return { ...document, children: document.children.map(prune), components: document.components.map((component) => ({ ...component, node: prune(component.node) })) };
}

/**
 * コンポーネントの定義のフレームに slot の印を付ける・外す。子は既定の中身になる。
 * 外したときは、そのフレームを指していたインスタンスの差し替えも一緒に外す。
 */
export function setComponentSlot(document: Document, componentId: string, nodeId: string, slot: boolean): Result.Result<Document, Error> {
  const definition = document.components.find((component) => component.id === componentId);
  if (!definition) return Result.fail(new Error(`コンポーネント定義が見つかりません: ${componentId}`));
  if (typeof slot !== "boolean") return Result.fail(new Error("slot は true か false で指定してください"));
  const target = collectNodes([definition.node]).find((node) => node.id === nodeId);
  if (!target) return Result.fail(new Error(`定義の中に要素が見つかりません: ${nodeId}`));
  if (target.type !== "frame") return Result.fail(new Error("slot はフレームにだけ付けられます"));
  if ((target.slot === true) === slot) return Result.succeed(document);
  const node = updateDefinitionNode(definition.node, nodeId, (current) => {
    if (current.type !== "frame") return current;
    const { slot: _removed, ...rest } = current;
    return slot ? { ...rest, slot: true } : rest;
  })!;
  const updated = { ...document, components: document.components.map((component) => component.id === componentId ? { ...component, node } : component) };
  return Result.succeed(slot ? updated : pruneSlots(updated));
}

function slotTarget(document: Document, instanceId: string, slotId: string): Result.Result<InstanceNode, Error> {
  const instance = findNode(document, instanceId);
  if (!instance || instance.type !== "instance") return Result.fail(new Error(`インスタンスが見つかりません: ${instanceId}`));
  const definitionOf = (ref: string) => document.components.find((component) => component.id === ref)?.node;
  const definition = definitionOf(instance.componentRef);
  if (!definition) return Result.fail(new Error(`コンポーネント定義が見つかりません: ${instance.componentRef}`));
  const target = overrideTarget(definition, slotId, definitionOf);
  if (target?.type !== "frame" || !target.slot) return Result.fail(new Error(`slot が見つかりません: ${slotId}`));
  return Result.succeed(instance);
}

/**
 * インスタンスの slot の中身を、文書の要素 `nodeIds` に差し替える。要素は元の場所から移し、ID はそのまま保つ。
 * 前の差し替えの中身のうち `nodeIds` に含めなかったものは消える。空の配列で slot を空にする。
 */
export function fillSlot(document: Document, instanceId: string, slotId: string, nodeIds: string[]): Result.Result<Document, Error> {
  const target = slotTarget(document, instanceId, slotId);
  if (Result.isFailure(target)) return target;
  if (!Array.isArray(nodeIds) || new Set(nodeIds).size !== nodeIds.length) return Result.fail(new Error("移す要素の ID を重複なく指定してください"));
  const nodes: DocumentNode[] = [];
  for (const id of nodeIds) {
    const node = findNode(document, id);
    if (!node) return Result.fail(new Error(`要素が見つかりません: ${id}`));
    if (node.type === "note") return Result.fail(new Error("メモは slot に入れられません"));
    const descendants = new Set(collectNodes([node]).map((item) => item.id));
    if (descendants.has(instanceId)) return Result.fail(new Error(`インスタンス自身やその親は slot に入れられません: ${id}`));
    if (nodeIds.some((other) => other !== id && descendants.has(other))) return Result.fail(new Error(`親と子を同時に指定できません: ${id}`));
    nodes.push(node);
  }
  // 要素を元の場所から取り除いてから、slot の中身を置き換える。
  const moving = new Set(nodeIds);
  const remove = (items: DocumentNode[]): DocumentNode[] => items.flatMap((node) => moving.has(node.id) ? [] : [mapChildGroups(node, remove)]);
  const removed = { ...document, children: remove(document.children) };
  return updateNode(removed, instanceId, (node) => node.type === "instance" ? { ...node, slots: { ...node.slots, [slotId]: nodes } } : node);
}

/** インスタンスの slot の差し替えを外し、定義の既定の中身に戻す。 */
export function resetSlot(document: Document, instanceId: string, slotId: string): Result.Result<Document, Error> {
  const target = slotTarget(document, instanceId, slotId);
  if (Result.isFailure(target)) return target;
  if (!target.value.slots || !(slotId in target.value.slots)) return Result.fail(new Error(`slot は差し替えられていません: ${slotId}`));
  return updateNode(document, instanceId, (node) => {
    if (node.type !== "instance" || !node.slots) return node;
    const { [slotId]: _removed, ...slots } = node.slots;
    const { slots: _all, ...rest } = node;
    return Object.keys(slots).length === 0 ? rest : { ...rest, slots };
  });
}
