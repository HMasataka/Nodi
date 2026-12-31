import { Result } from "@praha/byethrow";

import { isPositive } from "@/document/numbers.ts";
import { mapDocumentNodes } from "@/document/documentNodes.ts";
import { mapDocumentOverrides } from "@/document/overrides.ts";
import { sameValue } from "@/document/sameValue.ts";
import { validateName } from "@/document/commands/validation.ts";
import { copyName, newItemId, numberedName } from "@/document/commands/naming.ts";
import { DEFAULT_TEXT_STYLE, type Document, type InstanceOverride, type SharedTextStyle, type TextNode, type TextStyleField, type TextStyleRefs, type VariableRefs } from "@/document/types.ts";
import { findActiveAsset, pruneDeletedAssets } from "@/document/deletedAssets.ts";
import { findNode, updateNode } from "@/document/commands/tree.ts";
import { followedTextFields, syncVariableValues, TEXT_VARIABLE_FIELDS, withoutVariableRefs } from "@/document/variables.ts";
import { FONT_WEIGHT_ISSUE, isFontWeight, knownFontFamily } from "@/document/fonts.ts";

export type TextStyleValues = Pick<SharedTextStyle, TextStyleField>;
/** 文字スタイルの変更。`variableRefs` の null は、その参照を外して今の値を残す。 */
export type SharedTextStylePatch = Partial<TextStyleValues> & { name?: string; variableRefs?: { [Target in keyof TextStyleRefs]?: string | null } };

const pick = (source: TextStyleValues): TextStyleValues =>
  ({ fontFamily: source.fontFamily, fontWeight: source.fontWeight, fontSize: source.fontSize, lineHeight: source.lineHeight, letterSpacing: source.letterSpacing });

function valueIssue(document: Document, { fontFamily, fontWeight, fontSize, lineHeight, letterSpacing }: TextStyleValues): string | null {
  if (typeof fontFamily !== "string" || !knownFontFamily(document.fonts, fontFamily)) return `書体が見つかりません: ${String(fontFamily)}`;
  if (!isFontWeight(fontWeight)) return FONT_WEIGHT_ISSUE;
  if (!isPositive(fontSize)) return "文字サイズは正の有限値で指定してください";
  if (!isPositive(lineHeight)) return "行高は正の有限値で指定してください";
  return Number.isFinite(letterSpacing) ? null : "字間は有限値で指定してください";
}

/** 文字スタイルから変数を参照できない理由。`current` は変える前の参照で、削除済みの変数でも残せる。 */
function referenceIssue(document: Document, refs: TextStyleRefs, current: TextStyleRefs | undefined): string | null {
  for (const [target, type] of [["fontSize", "number"], ["font", "font"]] as const) {
    const id = refs[target];
    if (id === undefined || id === current?.[target]) continue;
    const variable = document.variables?.find((item) => item.id === id);
    if (!variable) return `変数が見つかりません: ${id}`;
    if (variable.deleted) return `削除済みの変数は参照できません: ${id}`;
    if (variable.type !== type) return `${target} には${type === "number" ? "数値" : "フォント"}の変数を参照してください`;
    if (variable.type === "number" && [variable.value, ...Object.values(variable.themes ?? {})].some((value) => value <= 0)) return "文字サイズには正の値の変数を参照してください";
  }
  return null;
}

function withTextStyles(document: Document, textStyles: SharedTextStyle[]): Document {
  const { textStyles: _removed, ...rest } = document;
  return syncVariableValues(textStyles.length === 0 ? rest : { ...rest, textStyles });
}

/** 今の値に `patch` を重ねる。値を直接変えた項目は、同時に参照も指定しない限り、変数の参照を外す。 */
function patched(document: Document, style: SharedTextStyle, { name = style.name, variableRefs = {}, ...values }: SharedTextStylePatch): Result.Result<SharedTextStyle, Error> {
  const named = validateName(name);
  if (Result.isFailure(named)) return named;
  const next = pick({ ...style, ...Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) });
  const issue = valueIssue(document, next);
  if (issue) return Result.fail(new Error(issue));
  const refs: TextStyleRefs = {};
  for (const target of ["fontSize", "font"] as const) {
    const edited = TEXT_VARIABLE_FIELDS[target].some((field) => next[field] !== style[field]);
    const id = variableRefs[target] === undefined && !edited ? style.variableRefs?.[target] : variableRefs[target];
    if (id) refs[target] = id;
  }
  const refIssue = referenceIssue(document, refs, style.variableRefs);
  if (refIssue) return Result.fail(new Error(refIssue));
  return Result.succeed({ id: style.id, name, ...next, ...(Object.keys(refs).length === 0 ? {} : { variableRefs: refs }) });
}

/** 文字スタイルを末尾に足す。指定しない項目は、新しいテキストと同じ値にする。 */
export function addTextStyle(document: Document, input: SharedTextStylePatch = {}): Result.Result<{ document: Document; textStyle: SharedTextStyle }, Error> {
  const styles = document.textStyles ?? [];
  const base: SharedTextStyle = { id: newItemId("ts_", styles), name: numberedName("文字スタイル", styles.map((item) => item.name)), ...pick(DEFAULT_TEXT_STYLE) };
  const created = patched(document, base, input);
  if (Result.isFailure(created)) return created;
  const next = withTextStyles(document, [...styles, created.value]);
  return Result.succeed({ document: next, textStyle: next.textStyles!.find((item) => item.id === base.id)! });
}

/** 文字スタイルの名前・値・変数の参照を変え、使っているテキストに反映する。 */
export function updateTextStyle(document: Document, id: string, patch: SharedTextStylePatch): Result.Result<Document, Error> {
  const styles = document.textStyles ?? [];
  const current = styles.find((item) => item.id === id);
  if (!current) return Result.fail(new Error(`文字スタイルが見つかりません: ${id}`));
  const next = patched(document, current, patch);
  if (Result.isFailure(next)) return next;
  return Result.succeed(sameValue(current, next.value) ? document : withTextStyles(document, styles.map((item) => item.id === id ? next.value : item)));
}

export function duplicateTextStyle(document: Document, id: string): Result.Result<{ document: Document; textStyle: SharedTextStyle }, Error> {
  const styles = document.textStyles ?? [];
  const index = styles.findIndex((item) => item.id === id);
  if (index < 0) return Result.fail(new Error(`文字スタイルが見つかりません: ${id}`));
  const textStyle = { ...structuredClone(styles[index]), id: newItemId("ts_", styles), name: copyName(styles[index].name, styles) };
  return Result.succeed({ document: withTextStyles(document, [...styles.slice(0, index + 1), textStyle, ...styles.slice(index + 1)]), textStyle });
}

/** 文字スタイルに従う項目が参照している変数。書体と太さは一組で参照するので、片方だけ従うときは参照を写さない。 */
function followedRefs(style: SharedTextStyle, followed: readonly TextStyleField[]): VariableRefs {
  return Object.fromEntries(Object.entries(style.variableRefs ?? {}).filter(([target]) => TEXT_VARIABLE_FIELDS[target as keyof TextStyleRefs].every((field) => followed.includes(field))));
}

/** 文字スタイルとのつながりを外す。値と変数の参照は写して、見た目を保つ。 */
function detached(node: TextNode, style: SharedTextStyle): TextNode {
  const followed = followedTextFields(node.textStyle);
  const { textStyle: _removed, ...rest } = node;
  const refs = { ...node.variableRefs, ...followedRefs(style, followed) };
  return { ...rest, style: { ...node.style, ...pickFields(style, followed) }, ...(Object.keys(refs).length === 0 ? {} : { variableRefs: refs }) };
}

const pickFields = (style: SharedTextStyle, fields: readonly TextStyleField[]) => Object.fromEntries(fields.map((field) => [field, style[field]]));

/** 文字スタイルを削除する。使っていたテキストと上書きには、同じ値と変数の参照を写す。 */
export function removeTextStyle(document: Document, id: string): Result.Result<Document, Error> {
  const styles = document.textStyles ?? [];
  const style = styles.find((item) => item.id === id);
  if (!style) return Result.fail(new Error(`文字スタイルが見つかりません: ${id}`));
  const nodes = mapDocumentNodes(document, (node) => node.type === "text" && node.textStyle?.id === id ? detached(node, style) : node);
  const overrides = mapDocumentOverrides(nodes, (override) => {
    const { textStyle, ...rest } = override;
    const ref = textStyle as TextNode["textStyle"] | null;
    if (ref?.id !== id) return override;
    const followed = followedTextFields(ref);
    const refs = { ...rest.variableRefs as InstanceOverride | undefined, ...followedRefs(style, followed) };
    // 定義の要素が別の文字スタイルを使っていても、写した値に従わせる。
    return { ...rest, textStyle: null, style: { ...rest.style as InstanceOverride | undefined, ...pickFields(style, followed) }, ...(Object.keys(refs).length === 0 ? {} : { variableRefs: refs }) };
  });
  return Result.succeed(pruneDeletedAssets(withTextStyles(overrides, styles.filter((item) => item.id !== id))));
}

/** テキストに文字スタイルを当てる。直接変えた項目と変数の参照は外し、すべての項目を文字スタイルに従わせる。`null` でつながりを外し、今の見た目を残す。 */
export function applyTextStyle(document: Document, nodeId: string, styleId: string | null): Result.Result<Document, Error> {
  const node = findNode(document, nodeId);
  if (!node || node.type !== "text") return Result.fail(new Error(`テキストが見つかりません: ${nodeId}`));
  const target = styleId ?? node.textStyle?.id;
  if (target === undefined) return Result.succeed(document);
  const style = document.textStyles?.find((item) => item.id === target);
  if (!style) return Result.fail(new Error(`文字スタイルが見つかりません: ${target}`));
  const applied = updateNode(document, nodeId, (current) => {
    if (current.type !== "text") return current;
    return styleId === null ? detached(current, style) : { ...withoutVariableRefs(current, ["fontSize", "font"]) as TextNode, textStyle: { id: styleId } };
  });
  return Result.isFailure(applied) ? applied : Result.succeed(syncVariableValues(applied.value));
}

/** テキストの今の書式から文字スタイルを作り、そのテキストに当てる。 */
export function addTextStyleFrom(document: Document, nodeId: string): Result.Result<{ document: Document; textStyle: SharedTextStyle }, Error> {
  const node = findNode(document, nodeId);
  if (!node || node.type !== "text") return Result.fail(new Error(`テキストが見つかりません: ${nodeId}`));
  const current = document.textStyles?.find((item) => item.id === node.textStyle?.id);
  const refs = (current ? detached(node, current) : node).variableRefs ?? {};
  // 削除済みの変数は新しく参照できないので、値だけを写す。
  const active = (id: string | undefined) => id !== undefined && findActiveAsset(document.variables, id) ? id : undefined;
  const created = addTextStyle(document, { ...pick(node.style), variableRefs: { fontSize: active(refs.fontSize), font: active(refs.font) } });
  if (Result.isFailure(created)) return created;
  const applied = applyTextStyle(created.value.document, nodeId, created.value.textStyle.id);
  return Result.isFailure(applied) ? applied : Result.succeed({ document: applied.value, textStyle: created.value.textStyle });
}
