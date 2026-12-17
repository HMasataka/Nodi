import { Result } from "@praha/byethrow";

import { findVariant } from "@/document/instances.ts";
import { mapChildGroups } from "@/document/childGroups.ts";
import type { OverrideValidator } from "@/document/overrides.ts";
import type { ComponentDefinition, ComponentProperty, ComponentVariant, Document, DocumentNode, InstanceNode, InstanceOverride } from "@/document/types.ts";
import { findNode, updateNode } from "@/document/commands/tree.ts";
import { type InstanceOverridePatch, overridePatch, overridePatchFromEdit, withoutOverride } from "@/document/commands/instance.ts";

type Values = Record<string, string>;

function findComponent(document: Document, componentId: string): Result.Result<ComponentDefinition, Error> {
  const component = document.components.find((item) => item.id === componentId);
  return component ? Result.succeed(component) : Result.fail(new Error(`コンポーネント定義が見つかりません: ${componentId}`));
}

function replaceComponent(document: Document, component: ComponentDefinition): Document {
  return { ...document, components: document.components.map((item) => item.id === component.id ? component : item) };
}

function label(values: Values): string {
  return Object.entries(values).map(([key, value]) => `${key}=${value}`).join(", ");
}

function nameIssue(name: unknown, subject: string): Error | null {
  return typeof name === "string" && name.trim().length > 0 ? null : new Error(`${subject}は空にできません`);
}

function valuesIssue(values: unknown): Error | null {
  if (!Array.isArray(values) || values.length === 0) return new Error("属性の値を1つ以上指定してください");
  for (const value of values) {
    const issue = nameIssue(value, "属性の値");
    if (issue) return issue;
  }
  return new Set(values).size === values.length ? null : new Error("属性の値が重複しています");
}

// 文書と定義の中のすべてのインスタンス（slot の中身も含む）へ `update` を掛ける。
function mapInstances(document: Document, update: (node: InstanceNode) => InstanceNode): Document {
  const visit = (node: DocumentNode): DocumentNode => {
    const mapped = mapChildGroups(node, (nodes) => nodes.map(visit));
    return mapped.type === "instance" ? update(mapped) : mapped;
  };
  return { ...document, children: document.children.map(visit), components: document.components.map((component) => ({ ...component, node: visit(component.node) })) };
}

function collectInstances(document: Document): InstanceNode[] {
  const found: InstanceNode[] = [];
  mapInstances(document, (node) => { found.push(node); return node; });
  return found;
}

function variantOf(component: ComponentDefinition, values: Values): Result.Result<ComponentVariant, Error> {
  if (!component.variants) return Result.fail(new Error(`組み合わせを持たないコンポーネントです: ${component.id}`));
  const variant = findVariant(component.variants, values);
  return variant ? Result.succeed(variant) : Result.fail(new Error(`組み合わせが見つかりません: ${label(values)}`));
}

// 組み合わせは全属性の、宣言済みの値を指定する。
function combinationIssue(properties: readonly ComponentProperty[], values: Values): Error | null {
  if (values === null || typeof values !== "object") return new Error("組み合わせは属性名と値の組で指定してください");
  for (const key of Object.keys(values)) {
    if (!properties.some((property) => property.name === key)) return new Error(`属性が見つかりません: ${key}`);
  }
  for (const property of properties) {
    if (!Object.prototype.hasOwnProperty.call(values, property.name)) return new Error(`属性の値を指定してください: ${property.name}`);
    if (!property.values.includes(values[property.name])) return new Error(`属性の値が見つかりません: ${property.name}=${values[property.name]}`);
  }
  return null;
}

/**
 * コンポーネントに属性を足す。今ある組み合わせと、組み合わせを選んでいるインスタンスには最初の値を入れる。
 * 属性を持たないコンポーネントでは、今の見た目を最初の値の組み合わせにする。
 */
export function addComponentProperty(document: Document, componentId: string, name: string, values: string[]): Result.Result<Document, Error> {
  const component = findComponent(document, componentId);
  if (Result.isFailure(component)) return component;
  const issue = nameIssue(name, "属性名") ?? valuesIssue(values);
  if (issue) return Result.fail(issue);
  const properties = component.value.properties ?? [];
  if (properties.some((property) => property.name === name)) return Result.fail(new Error(`属性名が重複しています: ${name}`));
  const [first] = values;
  const variants = component.value.variants ?? [{ values: {}, overrides: {} }];
  const updated = replaceComponent(document, { ...component.value, properties: [...properties, { name, values: [...values] }],
    variants: variants.map((variant) => ({ ...variant, values: { ...variant.values, [name]: first } })) });
  return Result.succeed(mapInstances(updated, (node) => node.componentRef === componentId && node.variant ? { ...node, variant: { ...node.variant, [name]: first } } : node));
}

/**
 * 属性の名前と値の一覧を変える。`values` は表示の順で、組み合わせが使っている値は外せない。
 * `renames`（今の値 → 新しい値）を渡すと、組み合わせとインスタンスの値も付け替える。
 */
export function updateComponentProperty(
  document: Document, componentId: string, name: string,
  patch: { name?: string; values?: string[]; renames?: Record<string, string> },
): Result.Result<Document, Error> {
  const component = findComponent(document, componentId);
  if (Result.isFailure(component)) return component;
  const properties = component.value.properties ?? [];
  const property = properties.find((item) => item.name === name);
  if (!property) return Result.fail(new Error(`属性が見つかりません: ${name}`));
  const nextName = patch.name ?? name;
  const issue = nameIssue(nextName, "属性名");
  if (issue) return Result.fail(issue);
  if (nextName !== name && properties.some((item) => item.name === nextName)) return Result.fail(new Error(`属性名が重複しています: ${nextName}`));
  const renames = patch.renames ?? {};
  for (const [from, to] of Object.entries(renames)) {
    if (!property.values.includes(from)) return Result.fail(new Error(`属性の値が見つかりません: ${name}=${from}`));
    const toIssue = nameIssue(to, "属性の値");
    if (toIssue) return Result.fail(toIssue);
  }
  const rename = (value: string) => renames[value] ?? value;
  const nextValues = patch.values ?? property.values.map(rename);
  const valueIssue = valuesIssue(nextValues);
  if (valueIssue) return Result.fail(valueIssue);
  const variants = (component.value.variants ?? []).map((variant) => {
    const { [name]: value, ...rest } = variant.values;
    return { ...variant, values: { ...rest, [nextName]: rename(value) } };
  });
  const missing = variants.find((variant) => !nextValues.includes(variant.values[nextName]));
  if (missing) return Result.fail(new Error(`組み合わせが使っている値は外せません: ${nextName}=${missing.values[nextName]}`));
  const nextProperties = properties.map((item) => item === property ? { name: nextName, values: [...nextValues] } : item);
  const keys = new Set<string>();
  for (const variant of variants) {
    const key = JSON.stringify(nextProperties.map((item) => variant.values[item.name]));
    if (keys.has(key)) return Result.fail(new Error(`組み合わせが重複します: ${label(variant.values)}`));
    keys.add(key);
  }
  const updated = replaceComponent(document, { ...component.value, properties: nextProperties, variants });
  return Result.succeed(mapInstances(updated, (node) => {
    if (node.componentRef !== componentId || !node.variant) return node;
    const { [name]: value, ...rest } = node.variant;
    return { ...node, variant: { ...rest, [nextName]: rename(value) } };
  }));
}

/**
 * 属性を外す。外した後に同じになる組み合わせがあるときは拒否する（先に組み合わせを外す）。
 * 最後の属性を外すと、最初の組み合わせの差分を既定のツリーに残さず、属性と組み合わせごと外す。
 */
export function removeComponentProperty(document: Document, componentId: string, name: string): Result.Result<Document, Error> {
  const component = findComponent(document, componentId);
  if (Result.isFailure(component)) return component;
  const properties = component.value.properties ?? [];
  if (!properties.some((property) => property.name === name)) return Result.fail(new Error(`属性が見つかりません: ${name}`));
  const rest = properties.filter((property) => property.name !== name);
  const variants = (component.value.variants ?? []).map((variant) => {
    const { [name]: _removed, ...values } = variant.values;
    return { ...variant, values };
  });
  if (rest.length === 0 && variants.length > 1) return Result.fail(new Error("組み合わせが2つ以上あるうちは最後の属性を外せません。先に組み合わせを外してください"));
  const keys = new Set<string>();
  for (const variant of variants) {
    const key = JSON.stringify(rest.map((property) => variant.values[property.name]));
    if (keys.has(key)) return Result.fail(new Error(`属性を外すと組み合わせが重複します: ${label(variant.values)}`));
    keys.add(key);
  }
  if (rest.length === 0 && variants.some((variant) => Object.keys(variant.overrides).length > 0)) {
    return Result.fail(new Error("差分を持つ組み合わせがあるうちは最後の属性を外せません。先に差分を外してください"));
  }
  const { properties: _properties, variants: _variants, ...plain } = component.value;
  const updated = replaceComponent(document, rest.length === 0 ? plain : { ...component.value, properties: rest, variants });
  return Result.succeed(mapInstances(updated, (node) => {
    if (node.componentRef !== componentId || !node.variant) return node;
    const { [name]: _removed, ...values } = node.variant;
    if (rest.length > 0) return { ...node, variant: values };
    const { variant: _variant, ...instance } = node;
    return instance;
  }));
}

/** 組み合わせを足す。差分は空で、既定のツリーと同じ見た目から始まる。 */
export function addComponentVariant(document: Document, componentId: string, values: Values): Result.Result<Document, Error> {
  const component = findComponent(document, componentId);
  if (Result.isFailure(component)) return component;
  if (!component.value.properties) return Result.fail(new Error(`属性を持たないコンポーネントです。先に属性を足してください: ${componentId}`));
  const issue = combinationIssue(component.value.properties, values);
  if (issue) return Result.fail(issue);
  if (findVariant(component.value.variants, values)) return Result.fail(new Error(`組み合わせが重複しています: ${label(values)}`));
  return Result.succeed(replaceComponent(document, { ...component.value, variants: [...(component.value.variants ?? []), { values: { ...values }, overrides: {} }] }));
}

/** 組み合わせを外す。使っているインスタンス（選ばずに最初の組み合わせで描いているものを含む）があるときと、最後の組み合わせは拒否する。 */
export function removeComponentVariant(document: Document, componentId: string, values: Values): Result.Result<Document, Error> {
  const component = findComponent(document, componentId);
  if (Result.isFailure(component)) return component;
  const variant = variantOf(component.value, values);
  if (Result.isFailure(variant)) return variant;
  const variants = component.value.variants!;
  if (variants.length === 1) return Result.fail(new Error("最後の組み合わせは外せません。属性ごと外してください"));
  const used = collectInstances(document).some((node) => node.componentRef === componentId && findVariant(variants, node.variant) === variant.value);
  if (used) return Result.fail(new Error(`使っているインスタンスがある組み合わせは外せません: ${label(values)}`));
  return Result.succeed(replaceComponent(document, { ...component.value, variants: variants.filter((item) => item !== variant.value) }));
}

function updateVariant(document: Document, component: ComponentDefinition, target: ComponentVariant, overrides: Record<string, InstanceOverride>): Document {
  return replaceComponent(document, { ...component, variants: component.variants!.map((item) => item === target ? { ...item, overrides } : item) });
}

/** 組み合わせの差分を設定する。指定の形と規則はインスタンスの上書き（`setInstanceOverride`）と同じ。 */
export function setComponentVariantOverride(document: Document, componentId: string, values: Values, childId: string, input: InstanceOverridePatch, validate: OverrideValidator): Result.Result<Document, Error> {
  const component = findComponent(document, componentId);
  if (Result.isFailure(component)) return component;
  const variant = variantOf(component.value, values);
  if (Result.isFailure(variant)) return variant;
  // 組み合わせの差分は、定義のルート（組み合わせごとの寸法や地の色）も指せる。
  const value = overridePatch(document, component.value.node, childId, variant.value.overrides[childId], input, validate, { allowRoot: true });
  if (Result.isFailure(value)) return value;
  const overrides = { ...variant.value.overrides, [childId]: value.value };
  return Result.succeed(updateVariant(document, component.value, variant.value, overrides));
}

/** 組み合わせの差分を、ふだんの編集コマンド `edit` で `base`（定義の要素に差分を重ねた要素）を変えたものとして設定する。何も変わらなければ文書をそのまま返す。 */
export function editComponentVariantOverride(document: Document, componentId: string, values: Values, childId: string, base: DocumentNode,
  edit: (scratch: Document, id: string) => Result.Result<Document, Error>, validate: OverrideValidator): Result.Result<Document, Error> {
  const patch = overridePatchFromEdit(document, base, edit);
  if (Result.isFailure(patch)) return patch;
  if (Object.keys(patch.value).length === 0) return Result.succeed(document);
  return setComponentVariantOverride(document, componentId, values, childId, patch.value, validate);
}

/** 組み合わせの差分を外す。`paths`（`.` 区切りの属性パス）を渡すとその属性だけを外す。 */
export function resetComponentVariantOverride(document: Document, componentId: string, values: Values, childId: string, validate: OverrideValidator, paths?: string[]): Result.Result<Document, Error> {
  const component = findComponent(document, componentId);
  if (Result.isFailure(component)) return component;
  const variant = variantOf(component.value, values);
  if (Result.isFailure(variant)) return variant;
  const overrides = withoutOverride(document, component.value.node, variant.value.overrides, childId, validate, paths, { allowRoot: true });
  if (Result.isFailure(overrides)) return overrides;
  return Result.succeed(updateVariant(document, component.value, variant.value, overrides.value));
}

/** 組み合わせで描いたときの定義のルートの寸法（差分がルートの幅・高さを変えていればその値）。 */
export function variantSize(component: ComponentDefinition, variant: ComponentVariant | undefined): { width: number; height: number } {
  const root = variant?.overrides[component.node.id];
  return { width: typeof root?.width === "number" ? root.width : component.node.width, height: typeof root?.height === "number" ? root.height : component.node.height };
}

/**
 * インスタンスの組み合わせを切り換える。`values` は今の組み合わせに重ねるので、変える属性だけを指定できる。
 * インスタンスの上書きはそのまま残す。幅・高さが今の組み合わせの寸法のままなら、新しい組み合わせの寸法に合わせる。
 */
export function setInstanceVariant(document: Document, instanceId: string, values: Values): Result.Result<Document, Error> {
  const instance = findNode(document, instanceId);
  if (!instance || instance.type !== "instance") return Result.fail(new Error(`インスタンスが見つかりません: ${instanceId}`));
  const component = findComponent(document, instance.componentRef);
  if (Result.isFailure(component)) return component;
  if (!component.value.variants) return Result.fail(new Error(`組み合わせを持たないコンポーネントです: ${component.value.id}`));
  const current = findVariant(component.value.variants, instance.variant);
  const selection = { ...(current?.values ?? {}), ...values };
  const next = variantOf(component.value, selection);
  if (Result.isFailure(next)) return next;
  const before = variantSize(component.value, current);
  const after = variantSize(component.value, next.value);
  return updateNode(document, instanceId, (node) => node.type !== "instance" ? node : {
    ...node, variant: { ...next.value.values },
    width: node.width === before.width ? after.width : node.width,
    height: node.height === before.height ? after.height : node.height,
  });
}

