import { Result } from "@praha/byethrow";

import { overrideTarget } from "@/document/overridePath.ts";
import { withoutVariableRefs } from "@/document/variables.ts";
import { childNodes, mapChildGroups } from "@/document/childGroups.ts";
import type { Document, DocumentNode, InstanceOverride, VariableTarget } from "@/document/types.ts";

/**
 * 種類ごとの、上書きできない属性。これ以外の属性はすべて上書きできる。
 * 新しい属性を足すときは、上書きできるか、ここで除くかを決める（tests/override-attributes.test.ts が確かめる）。
 */
export const OVERRIDE_EXCLUDED_KEYS: Record<DocumentNode["type"], readonly string[]> = {
  frame: ["id", "type", "children", "slot"],
  rectangle: ["id", "type", "isMask"],
  ellipse: ["id", "type", "isMask"],
  path: ["id", "type"],
  text: ["id", "type"],
  image: ["id", "type"],
  icon: ["id", "type"],
  instance: ["id", "type", "componentRef", "overrides", "slots"],
  // メモはコンポーネントの中に置けないので、上書きの対象にならない。
  note: ["id", "type", "name", "content", "exportable"],
};

/** 中の属性ごとに重ねるオブジェクトの属性パス。それ以外の値は丸ごと置き換える。 */
const MERGED_PATHS = new Set(["style", "style.stroke", "style.border", "style.filters", "variableRefs"]);

/** `null` で外す、省略可能な指定の属性パス。 */
function removable(path: string): boolean {
  return path === "theme" || path === "annotation" || path === "paddingRef" || path === "gapRef" || path === "style.stroke.dash"
    || /^variableRefs\.[^.]+$/.test(path) || /^style\.border\.(top|right|bottom|left)$/.test(path);
}

/** 上書きの問題。`path` は重ねた要素の中の位置。 */
export interface OverrideIssue { path: (string | number)[]; message: string }

/**
 * 上書きを定義の要素へ重ねた結果が要素として正しいかを確かめる関数。要素の検証は保存形式の側にあるので、
 * 編集コマンドは呼び出し側（画面・MCP）からこれを受け取る（src/persistence/format.ts の overrideValueIssues）。
 */
export type OverrideValidator = (document: Document, target: DocumentNode, override: InstanceOverride) => OverrideIssue[];

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const join = (path: string, key: string) => path === "" ? key : `${path}.${key}`;

/** 種類に合わない（上書きできない）属性の名前。 */
export function excludedOverrideKeys(type: DocumentNode["type"], override: InstanceOverride): string[] {
  const excluded = new Set(OVERRIDE_EXCLUDED_KEYS[type]);
  return Object.keys(override).filter((key) => excluded.has(key));
}

/**
 * 上書き同士を重ねる。`patch` の属性を優先し、中の属性ごとに重ねるオブジェクトは属性ごとに重ねる。
 * 外側のインスタンスの上書きを内側に重ねるときと、上書きを足すときに使う。
 */
export function mergeOverrides(base: InstanceOverride, patch: InstanceOverride, path = ""): InstanceOverride {
  const result: InstanceOverride = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const at = join(path, key);
    const current = result[key];
    result[key] = MERGED_PATHS.has(at) && isPlainObject(value) && isPlainObject(current) ? mergeOverrides(current, value, at) : value;
  }
  return result;
}

function applyPatch(target: Record<string, unknown>, patch: InstanceOverride, path: string): Record<string, unknown> {
  const result: Record<string, unknown> = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    const at = join(path, key);
    if (value === null && removable(at)) delete result[key];
    // 上書きでは既定値も明示する。並びに従う・裏返さない向きは、要素では属性を持たないことで表す。
    else if (at === "layoutPositioning" && value === "auto") delete result[key];
    else if ((at === "flipX" || at === "flipY") && value === false) delete result[key];
    else if (MERGED_PATHS.has(at) && isPlainObject(value)) {
      const merged = applyPatch(isPlainObject(result[key]) ? result[key] as Record<string, unknown> : {}, value, at);
      if (at === "variableRefs" && Object.keys(merged).length === 0) delete result[key];
      else result[key] = merged;
    } else result[key] = value;
  }
  return result;
}

function hasPath(override: InstanceOverride, path: string): boolean {
  let current: unknown = override;
  for (const key of path.split(".")) {
    if (!isPlainObject(current) || !(key in current)) return false;
    current = current[key];
  }
  return true;
}

/** 上書きの属性パスの値。上書きしていなければ undefined。 */
export function overrideValueAt(override: InstanceOverride | undefined, path: string): unknown {
  let current: unknown = override;
  for (const key of path.split(".")) {
    if (!isPlainObject(current) || !(key in current)) return undefined;
    current = current[key];
  }
  return current;
}

/**
 * インスタンスの上書きを定義の要素へ重ねる。重ねた結果の検証は呼び出し側（保存形式・編集コマンド）で行う。
 * 値を上書きした属性は、上書きで参照も指定しない限り、定義での変数・共通余白の参照を外す。
 */
export function applyOverride(node: DocumentNode, override: InstanceOverride | undefined): DocumentNode {
  if (!override || Object.keys(override).length === 0) return node;
  const result = applyPatch(node as unknown as Record<string, unknown>, override, "");
  // 装飾範囲は本文の位置に結び付くので、本文だけを上書きしたときは定義の装飾範囲を外す。
  if ("content" in override && !("marks" in override)) delete result.marks;
  if ("padding" in override && !("paddingRef" in override)) delete result.paddingRef;
  if ("gap" in override && !("gapRef" in override)) delete result.gapRef;
  const stroke = overrideValueAt(override, "style.stroke");
  const valued: [VariableTarget, boolean][] = [
    ["cornerRadius", hasPath(override, "style.cornerRadii")],
    ["strokeWidth", stroke === null || hasPath(override, "style.stroke.width")],
    ["fontSize", hasPath(override, "style.fontSize")],
    ["font", hasPath(override, "style.fontFamily") || hasPath(override, "style.fontWeight")],
  ];
  const detached = valued.flatMap(([target, overridden]) => overridden && !hasPath(override, `variableRefs.${target}`) ? [target] : []);
  return withoutVariableRefs(result as unknown as DocumentNode, detached);
}

/**
 * 上書きから属性パス（`.` 区切り）の値を外す。空になったオブジェクトも外す。上書きしていないパスなら undefined。
 */
export function removeOverridePath(override: InstanceOverride, path: string): InstanceOverride | undefined {
  if (!hasPath(override, path)) return undefined;
  const [key, ...rest] = path.split(".");
  if (rest.length === 0) {
    const { [key]: _removed, ...remaining } = override;
    return remaining;
  }
  const inner = removeOverridePath(override[key] as InstanceOverride, rest.join("."))!;
  const { [key]: _removed, ...remaining } = override;
  return Object.keys(inner).length === 0 ? remaining : { ...remaining, [key]: inner };
}

function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, index) => sameValue(item, right[index]));
  }
  if (!isPlainObject(left) || !isPlainObject(right)) return false;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => sameValue(left[key], right[key]));
}

/** 要素から消えた属性を、上書きの差分で表す値。表せなければ undefined。 */
function removedValue(path: string): unknown {
  if (removable(path)) return null;
  if (path === "layoutPositioning") return "auto";
  if (path === "flipX" || path === "flipY") return false;
  // 装飾範囲は空の並びで「装飾なし」を表す。
  if (path === "marks") return [];
  return undefined;
}

/** 差分。表せない変更があれば、その属性パスを `unrepresentable` に集める。 */
function diffObject(before: Record<string, unknown>, after: Record<string, unknown>, path: string, skipped: ReadonlySet<string>, unrepresentable: string[]): InstanceOverride {
  const result: InstanceOverride = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (path === "" && skipped.has(key)) continue;
    const at = join(path, key);
    const previous = before[key];
    const next = after[key];
    if (sameValue(previous, next)) continue;
    if (MERGED_PATHS.has(at) && (isPlainObject(next) || next === undefined) && isPlainObject(previous)) {
      const inner = diffObject(previous, isPlainObject(next) ? next : {}, at, skipped, unrepresentable);
      if (Object.keys(inner).length > 0) result[key] = inner;
      continue;
    }
    if (next === undefined) {
      const value = removedValue(at);
      if (value === undefined) unrepresentable.push(at);
      else result[key] = value;
      continue;
    }
    result[key] = next;
  }
  return result;
}

/**
 * 要素 `before` を `after` に変えた編集を、上書きの差分にする。`applyOverride(before, 差分)` が `after` の属性になる差分で、
 * 子と上書きできない属性は含めない。中の属性ごとに重ねるオブジェクトは変わった属性だけを、それ以外は値を丸ごと入れる。
 * 差分で表せない変更（外せない属性を外したなど）は失敗にする。
 */
export function overrideDiff(before: DocumentNode, after: DocumentNode): Result.Result<InstanceOverride, Error> {
  const skipped = new Set(["children", ...OVERRIDE_EXCLUDED_KEYS[before.type]]);
  const unrepresentable: string[] = [];
  const diff = diffObject(before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>, "", skipped, unrepresentable);
  return unrepresentable.length > 0 ? Result.fail(new Error(`この変更は上書きで表せません: ${unrepresentable.join(", ")}`)) : Result.succeed(diff);
}

/** 上書きの場所。`definition` は上書きを掛ける定義のツリー、`key` はその中の要素を指すパス（overridePath.ts の overrideTarget で要素を探せる）。 */
export interface OverridePlace { definition: DocumentNode | undefined; key: string }

/** 文書（コンポーネントの定義と slot の中身を含む）のすべてのインスタンスの上書きと、コンポーネントの組み合わせの差分に `map` を適用する。`undefined` を返した上書きは外す。 */
export function mapDocumentOverrides(document: Document, map: (override: InstanceOverride, place: OverridePlace) => InstanceOverride | undefined): Document {
  const definitionOf = (ref: string) => document.components.find((component) => component.id === ref)?.node;
  const mapOverrides = (definition: DocumentNode | undefined, overrides: Record<string, InstanceOverride>): Record<string, InstanceOverride> => {
    let changed = false;
    const result: Record<string, InstanceOverride> = {};
    for (const [key, override] of Object.entries(overrides)) {
      const next = map(override, { definition, key });
      if (next !== override) changed = true;
      if (next && Object.keys(next).length > 0) result[key] = next;
    }
    return changed ? result : overrides;
  };
  const visit = (node: DocumentNode): DocumentNode => {
    const mapped = mapChildGroups(node, (nodes) => nodes.map(visit));
    if (mapped.type !== "instance") return mapped;
    const overrides = mapOverrides(definitionOf(mapped.componentRef), mapped.overrides);
    return overrides === mapped.overrides ? mapped : { ...mapped, overrides };
  };
  return { ...document, children: document.children.map(visit), components: document.components.map((component) => ({ ...component, node: visit(component.node),
    ...(component.variants ? { variants: component.variants.map((variant) => ({ ...variant, overrides: mapOverrides(component.node, variant.overrides) })) } : {}) })) };
}

/** 文書（コンポーネントの定義と slot の中身を含む）のすべてのインスタンスの上書きと、コンポーネントの組み合わせの差分。 */
export function documentOverrides(document: Document): (OverridePlace & { override: InstanceOverride })[] {
  const definitionOf = (ref: string) => document.components.find((component) => component.id === ref)?.node;
  const entries = (definition: DocumentNode | undefined, overrides: Record<string, InstanceOverride>) =>
    Object.entries(overrides).map(([key, override]) => ({ definition, key, override }));
  const collect = (node: DocumentNode): (OverridePlace & { override: InstanceOverride })[] =>
    [...(node.type === "instance" ? entries(definitionOf(node.componentRef), node.overrides) : []), ...childNodes(node).flatMap(collect)];
  return [...document.children.flatMap(collect), ...document.components.flatMap((component) =>
    [...collect(component.node), ...(component.variants ?? []).flatMap((variant) => entries(component.node, variant.overrides))])];
}

/** すべての上書きと組み合わせの差分について、指した定義の要素に重ねた結果。差分どうしを重ねた結果は含まない。 */
export function overriddenNodes(document: Document): DocumentNode[] {
  const definitionOf = (ref: string) => document.components.find((component) => component.id === ref)?.node;
  return documentOverrides(document).flatMap(({ definition, key, override }) => {
    const target = definition && overrideTarget(definition, key, definitionOf);
    return target ? [applyOverride(target, override)] : [];
  });
}
