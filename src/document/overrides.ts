import { Result } from "@praha/byethrow";

import { sameValue } from "@/document/sameValue.ts";
import { textMarkIssue } from "@/document/textMarks.ts";
import { collectNodes, mapDocumentNodes, mapPreserving } from "@/document/documentNodes.ts";
import { type Document, type DocumentNode, type InstanceOverride, TEXT_STYLE_FIELDS, type TextStyleField, type TextStyleUse } from "@/document/types.ts";
import { editedVariableTargets, TEXT_VARIABLE_FIELDS, withChangedFields, withChangedTextFields, withoutVariableRefs } from "@/document/variables.ts";
import { mapRepeatCells, repeatCells } from "@/document/repeat.ts";
import { MERGED_OVERRIDE_PATHS, OVERRIDE_EXCLUDED_KEYS, overrideTarget } from "@/document/overridePath.ts";

const REMOVABLE_PATHS: ReadonlySet<string> = new Set(["grain", "backdropBlur", "textStyle", "theme", "annotation", "paddingRef", "gapRef", "rowGap", "gridColumns", "gridRowHeight", "style.stroke.dash", "style.stroke.align", "style.maxLines", "style.fontFeatures"]);

/** `null` で外す、省略可能な指定の属性パス。 */
function removable(path: string): boolean {
  return REMOVABLE_PATHS.has(path) || /^(variableRefs|interactions)\.[^.]+$/.test(path) || /^style\.border\.(top|right|bottom|left)$/.test(path);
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

/** 上書きが値か変数の参照を変える、文字スタイルの項目。 */
function overriddenTextFields(override: InstanceOverride): TextStyleField[] {
  const bound = (["fontSize", "font"] as const).filter((target) => typeof valueAt(override, `variableRefs.${target}`) === "string").flatMap((target): readonly TextStyleField[] => TEXT_VARIABLE_FIELDS[target]);
  return TEXT_STYLE_FIELDS.filter((field) => bound.includes(field) || hasPath(override, `style.${field}`));
}

/** 後から値を重ねた属性の、前の上書きにある参照を外す。残すと、重ねた値が描画で参照の値に戻る。 */
function withoutReplacedRefs(merged: InstanceOverride, patch: InstanceOverride): InstanceOverride {
  const { variableRefs, ...rest } = merged;
  if ("padding" in patch && !("paddingRef" in patch)) delete rest.paddingRef;
  if ("gap" in patch && !("gapRef" in patch)) delete rest.gapRef;
  if (!isPlainObject(variableRefs)) return variableRefs === undefined ? rest : { ...rest, variableRefs };
  const replaced: readonly string[] = editedVariableTargets((path) => replacesPath(patch, path)).filter((target) => !hasPath(patch, `variableRefs.${target}`));
  const refs = Object.fromEntries(Object.entries(variableRefs).filter(([target]) => !replaced.includes(target)));
  return Object.keys(refs).length === 0 ? rest : { ...rest, variableRefs: refs };
}

/**
 * 上書き同士を重ねる。`patch` の属性を優先し、中の属性ごとに重ねるオブジェクトは属性ごとに重ねる。
 * 1つの上書きに属性を足すときに使う。別々の上書きを重ねるときは `layerOverrides` を使う。
 */
export function mergeOverrides(base: InstanceOverride, patch: InstanceOverride, path = ""): InstanceOverride {
  const result: InstanceOverride = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const at = join(path, key);
    const current = result[key];
    result[key] = MERGED_OVERRIDE_PATHS.has(at) && isPlainObject(value) && isPlainObject(current) ? mergeOverrides(current, value, at) : value;
  }
  // 文字スタイルの上書きに後から重ねた書式の項目は、その文字スタイルより優先する。
  const fields = path === "" && isPlainObject(base.textStyle) && !("textStyle" in patch) ? overriddenTextFields(patch) : [];
  if (fields.length > 0) result.textStyle = withChangedFields(base.textStyle as unknown as TextStyleUse, fields);
  return path === "" ? withoutReplacedRefs(result, patch) : result;
}

/**
 * 別々に決めた上書き（組み合わせの差分とインスタンス、内側と外側のインスタンス）を重ねる。`outer` を優先する。
 * それぞれは正しくても、別の本文に付けた装飾範囲は重ねた本文に合わないことがあるので、合わなければ外す。
 */
export function layerOverrides(inner: InstanceOverride | undefined, outer: InstanceOverride | undefined): InstanceOverride {
  const merged = mergeOverrides(inner ?? {}, outer ?? {});
  const { marks, ...rest } = merged;
  return typeof merged.content === "string" && Array.isArray(marks) && textMarkIssue(merged.content, marks) !== null ? rest : merged;
}

function applyPatch(target: Record<string, unknown>, patch: InstanceOverride, path: string): Record<string, unknown> {
  const result: Record<string, unknown> = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    const at = join(path, key);
    if (value === null && removable(at)) delete result[key];
    // 上書きでは既定値も明示する。並びに従う・混ぜずに重ねる・裏返さない・傾けない向きは、要素では属性を持たないことで表す。
    else if (at === "layoutPositioning" && value === "auto") delete result[key];
    else if (at === "blendMode" && value === "normal") delete result[key];
    else if ((at === "flipX" || at === "flipY") && value === false) delete result[key];
    else if ((at === "skewX" || at === "skewY") && value === 0) delete result[key];
    else if (MERGED_OVERRIDE_PATHS.has(at) && isPlainObject(value)) {
      const merged = applyPatch(isPlainObject(result[key]) ? result[key] as Record<string, unknown> : {}, value, at);
      if ((at === "variableRefs" || at === "interactions") && Object.keys(merged).length === 0) delete result[key];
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

/** 上書きが属性パスの値を決めるか。途中のオブジェクトを `null` で外したとき（線をなくすなど）も含む。 */
function replacesPath(override: InstanceOverride, path: string): boolean {
  const keys = path.split(".");
  return hasPath(override, path) || keys.some((_, index) => index > 0 && valueAt(override, keys.slice(0, index).join(".")) === null);
}

/** 要素や上書きの、属性パス（`.` 区切り）の値。なければ undefined。 */
export function valueAt(source: unknown, path: string): unknown {
  let current: unknown = source;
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
  const result = applyPatch({ ...node }, override, "");
  // 装飾範囲は本文の位置に結び付くので、本文だけを上書きしたときは定義の装飾範囲を外す。
  if ("content" in override && !("marks" in override)) delete result.marks;
  if ("padding" in override && !("paddingRef" in override)) delete result.paddingRef;
  if ("gap" in override && !("gapRef" in override)) delete result.gapRef;
  const detached = editedVariableTargets((path) => replacesPath(override, path)).filter((target) => !hasPath(override, `variableRefs.${target}`));
  // 上書きは任意の属性の差分なので、重ねた結果が要素の形かは型で確かめられない。呼び出し側が検証する。
  const merged = withoutVariableRefs(result as unknown as DocumentNode, detached);
  // 文字スタイルも一緒に上書きしたときは、従わない項目をその上書きが決めている。
  if ("textStyle" in override) return merged;
  return withChangedTextFields(merged, overriddenTextFields(override));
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

/** 要素から消えた属性を、上書きの差分で表す値。表せなければ undefined。 */
function removedValue(path: string): unknown {
  if (removable(path)) return null;
  if (path === "layoutPositioning") return "auto";
  if (path === "blendMode") return "normal";
  if (path === "flipX" || path === "flipY") return false;
  if (path === "skewX" || path === "skewY") return 0;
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
    if (MERGED_OVERRIDE_PATHS.has(at) && (isPlainObject(next) || next === undefined) && isPlainObject(previous)) {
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
  const diff = diffObject({ ...before }, { ...after }, "", skipped, unrepresentable);
  return unrepresentable.length > 0 ? Result.fail(new Error(`この変更は上書きで表せません: ${unrepresentable.join(", ")}`)) : Result.succeed(withoutImpliedTextStyle(before, after, diff));
}

/** 書式の項目を上書きすれば、その項目は文字スタイルに従わなくなる。それだけの変更なら `textStyle` を省き、定義の文字スタイルに従い続ける。 */
function withoutImpliedTextStyle(before: DocumentNode, after: DocumentNode, diff: InstanceOverride): InstanceOverride {
  if (!("textStyle" in diff)) return diff;
  const { textStyle: _removed, ...rest } = diff;
  return sameValue(valueAt(applyOverride(before, rest), "textStyle"), valueAt(after, "textStyle")) ? rest : diff;
}

/** 上書きの場所。`definition` は上書きを掛ける定義のツリー、`key` はその中の要素を指すパス（overridePath.ts の overrideTarget で要素を探せる）。 */
export interface OverridePlace { definition: DocumentNode | undefined; key: string }

const definitionIn = (document: Document) => (ref: string) => document.components.find((component) => component.id === ref)?.node;

/**
 * 文書（コンポーネントの定義と slot の中身を含む）のすべてのインスタンスの上書きと、コンポーネントの組み合わせの差分に `map` を適用する。`undefined` を返した上書きは外す。
 * 要素そのものは `mapDocumentNodes` で変える。変更がなければ入力と同じ参照を返す。
 */
export function mapDocumentOverrides(document: Document, map: (override: InstanceOverride, place: OverridePlace) => InstanceOverride | undefined): Document {
  const definitionOf = definitionIn(document);
  const mapOverrides = <T extends { overrides: Record<string, InstanceOverride> }>(owner: T, definition: DocumentNode | undefined): T => {
    let changed = false;
    const overrides: Record<string, InstanceOverride> = {};
    for (const [key, override] of Object.entries(owner.overrides)) {
      const next = map(override, { definition, key });
      if (next !== override) changed = true;
      if (next && Object.keys(next).length > 0) overrides[key] = next;
    }
    return changed ? { ...owner, overrides } : owner;
  };
  const mapped = mapDocumentNodes(document, (node) => {
    if (node.type === "instance") return mapOverrides(node, definitionOf(node.componentRef));
    return node.type === "frame" ? mapRepeatCells(node, definitionOf, (override, key) => map(override, { definition: definitionOf(node.repeat!.componentRef), key })) : node;
  });
  const components = mapPreserving(mapped.components, (component) => {
    if (!component.variants) return component;
    const variants = mapPreserving(component.variants, (variant) => mapOverrides(variant, definitionOf(component.id)));
    return variants === component.variants ? component : { ...component, variants };
  });
  return components === mapped.components ? mapped : { ...mapped, components };
}

/** 文書（コンポーネントの定義と slot の中身を含む）のすべてのインスタンスの上書きと、繰り返しの行の値と、コンポーネントの組み合わせの差分。 */
export function documentOverrides(document: Document): (OverridePlace & { override: InstanceOverride })[] {
  const definitionOf = definitionIn(document);
  const entries = (definition: DocumentNode | undefined, overrides: Record<string, InstanceOverride>) =>
    Object.entries(overrides).map(([key, override]) => ({ definition, key, override }));
  const instanceOverrides = (nodes: DocumentNode[]) =>
    collectNodes(nodes).flatMap((node) => {
      if (node.type === "instance") return entries(definitionOf(node.componentRef), node.overrides);
      if (node.type !== "frame" || !node.repeat) return [];
      const definition = definitionOf(node.repeat.componentRef);
      return repeatCells(node.repeat, definitionOf).map(({ key, override }) => ({ definition, key, override }));
    });
  return [...instanceOverrides(document.children), ...document.components.flatMap((component) =>
    [...instanceOverrides([component.node]), ...(component.variants ?? []).flatMap((variant) => entries(component.node, variant.overrides))])];
}

/** すべての上書きと組み合わせの差分について、指した定義の要素に重ねた結果。差分どうしを重ねた結果は含まない。 */
export function overriddenNodes(document: Document): DocumentNode[] {
  const definitionOf = definitionIn(document);
  return documentOverrides(document).flatMap(({ definition, key, override }) => {
    const target = definition && overrideTarget(definition, key, definitionOf);
    return target ? [applyOverride(target, override)] : [];
  });
}
