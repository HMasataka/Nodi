import { Result } from "@praha/byethrow";

import { knownFontFamily } from "@/document/fonts.ts";
import { mapChildGroups } from "@/document/childGroups.ts";
import { validateName } from "@/document/commands/validation.ts";
import type { Document, DocumentNode, FontVariable, InstanceOverride, NumberVariable, Variable, VariableTarget, VariableType } from "@/document/types.ts";
import { findNode, updateNode } from "@/document/commands/tree.ts";
import { mapDocumentOverrides, removeOverridePath } from "@/document/overrides.ts";
import { syncVariableValues, TARGET_VARIABLE_TYPE, variableTargetsOf, withoutVariableRefs } from "@/document/variables.ts";

const BASE_NAMES: Record<VariableType, string> = { number: "数値", font: "フォント" };

/** 追加する変数の名前。種類ごとに「数値 1」「フォント 1」から順に、使われていない番号を選ぶ。 */
export function nextVariableName(document: Document, type: VariableType): string {
  const names = new Set((document.variables ?? []).map((item) => item.name));
  let number = 1;
  while (names.has(`${BASE_NAMES[type]} ${number}`)) number++;
  return `${BASE_NAMES[type]} ${number}`;
}

function numberIssue(value: unknown): string | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? null : "数値の変数は 0 以上の有限値で指定してください";
}

function fontIssue(document: Document, family: unknown, weight: unknown): string | null {
  if (typeof family !== "string" || !knownFontFamily(document.fonts, family)) return `書体が見つかりません: ${String(family)}`;
  if (typeof weight !== "number" || !Number.isInteger(weight) || weight < 100 || weight > 900 || weight % 100 !== 0) return "文字の太さは 100 から 900 までの 100 刻みで指定してください";
  return null;
}

function withVariables(document: Document, variables: Variable[]): Document {
  const { variables: _removed, ...rest } = document;
  return syncVariableValues(variables.length === 0 ? rest : { ...rest, variables });
}

function newId(document: Document): string {
  const used = new Set((document.variables ?? []).map((item) => item.id));
  let id: string;
  do id = `vr_${crypto.randomUUID()}`; while (used.has(id));
  return id;
}

export type AddVariableInput = { name?: string } & ({ type: "number"; value?: number } | { type: "font"; family?: string; weight?: number });

/** 変数を末尾に足す。数値の既定は 0、フォントの既定は標準の書体の 400。 */
export function addVariable(document: Document, input: AddVariableInput): Result.Result<{ document: Document; variable: Variable }, Error> {
  const name = input.name ?? nextVariableName(document, input.type);
  const named = validateName(name);
  if (Result.isFailure(named)) return named;
  let variable: Variable;
  if (input.type === "number") {
    const value = input.value ?? 0;
    const issue = numberIssue(value);
    if (issue) return Result.fail(new Error(issue));
    variable = { id: newId(document), name, type: "number", value };
  } else if (input.type === "font") {
    const family = input.family ?? "default";
    const weight = input.weight ?? 400;
    const issue = fontIssue(document, family, weight);
    if (issue) return Result.fail(new Error(issue));
    variable = { id: newId(document), name, type: "font", family, weight };
  } else return Result.fail(new Error("変数の種類は number か font で指定してください"));
  return Result.succeed({ document: withVariables(document, [...(document.variables ?? []), variable]), variable });
}

function updateVariable(document: Document, id: string, update: (variable: Variable) => Variable | string): Result.Result<Document, Error> {
  const variables = document.variables ?? [];
  const target = variables.find((item) => item.id === id);
  if (!target) return Result.fail(new Error(`変数が見つかりません: ${id}`));
  const next = update(target);
  if (typeof next === "string") return Result.fail(new Error(next));
  if (next === target) return Result.succeed(document);
  return Result.succeed(withVariables(document, variables.map((item) => item.id === id ? next : item)));
}

export function renameVariable(document: Document, id: string, name: string): Result.Result<Document, Error> {
  const named = validateName(name);
  if (Result.isFailure(named)) return named;
  return updateVariable(document, id, (variable) => variable.name === name ? variable : { ...variable, name });
}

/** 数値の変数の値（既定のテーマの値）を変える。文字サイズから参照されている変数は正の値に限る。 */
export function setNumberVariable(document: Document, id: string, value: number): Result.Result<Document, Error> {
  const issue = numberIssue(value);
  if (issue) return Result.fail(new Error(issue));
  return updateVariable(document, id, (variable) => {
    if (variable.type !== "number") return `数値の変数ではありません: ${variable.name}`;
    if (value === 0 && usedFor(document, id, "fontSize")) return "文字サイズから参照されている変数は 0 にできません";
    return variable.value === value ? variable : { ...variable, value };
  });
}

/** 数値の変数の、既定以外のテーマの値を変える。`null` で外し、既定のテーマの値を使う。 */
export function setNumberVariableTheme(document: Document, id: string, theme: string, value: number | null): Result.Result<Document, Error> {
  const themes = document.themes ?? [];
  if (!themes.includes(theme)) return Result.fail(new Error(`テーマが見つかりません: ${theme}`));
  if (themes[0] === theme) return Result.fail(new Error(`最初のテーマの値は変数の値そのものを変えてください: ${theme}`));
  if (value !== null) { const issue = numberIssue(value); if (issue) return Result.fail(new Error(issue)); }
  return updateVariable(document, id, (variable) => {
    if (variable.type !== "number") return `数値の変数ではありません: ${variable.name}`;
    if (value === 0 && usedFor(document, id, "fontSize")) return "文字サイズから参照されている変数は 0 にできません";
    if ((variable.themes?.[theme] ?? null) === value) return variable;
    const values = { ...variable.themes };
    if (value === null) delete values[theme];
    else values[theme] = value;
    const { themes: _removed, ...rest } = variable;
    return (Object.keys(values).length === 0 ? rest : { ...rest, themes: values }) as NumberVariable;
  });
}

/** フォントの変数の書体と太さを変える。指定しない項目は保つ。 */
export function setFontVariable(document: Document, id: string, patch: { family?: string; weight?: number }): Result.Result<Document, Error> {
  return updateVariable(document, id, (variable) => {
    if (variable.type !== "font") return `フォントの変数ではありません: ${variable.name}`;
    const next: FontVariable = { ...variable, family: patch.family ?? variable.family, weight: patch.weight ?? variable.weight };
    return fontIssue(document, next.family, next.weight) ?? (next.family === variable.family && next.weight === variable.weight ? variable : next);
  });
}

export function duplicateVariable(document: Document, id: string): Result.Result<{ document: Document; variable: Variable }, Error> {
  const variables = document.variables ?? [];
  const index = variables.findIndex((item) => item.id === id);
  if (index < 0) return Result.fail(new Error(`変数が見つかりません: ${id}`));
  const names = new Set(variables.map((item) => item.name));
  let name = `${variables[index].name} のコピー`;
  for (let number = 2; names.has(name); number++) name = `${variables[index].name} のコピー ${number}`;
  const variable = { ...structuredClone(variables[index]), id: newId(document), name };
  return Result.succeed({ document: withVariables(document, [...variables.slice(0, index + 1), variable, ...variables.slice(index + 1)]), variable });
}

function mapAllNodes(document: Document, map: (node: DocumentNode) => DocumentNode): Document {
  const visit = (node: DocumentNode): DocumentNode => mapChildGroups(map(node), (nodes) => nodes.map(visit));
  return { ...document, children: document.children.map(visit), components: document.components.map((component) => ({ ...component, node: visit(component.node) })) };
}

function usedFor(document: Document, id: string, target: VariableTarget): boolean {
  let used = false;
  mapAllNodes(document, (node) => { if (node.variableRefs?.[target] === id) used = true; return node; });
  return used;
}

/** 変数を外す。参照していた属性は、外す前の値（既定のテーマの値）のまま固定する。 */
export function removeVariable(document: Document, id: string): Result.Result<Document, Error> {
  const variables = document.variables ?? [];
  if (!variables.some((item) => item.id === id)) return Result.fail(new Error(`変数が見つかりません: ${id}`));
  const detached = mapDocumentOverrides(mapAllNodes(syncVariableValues(document), (node) => withoutVariableRefs(node,
    Object.entries(node.variableRefs ?? {}).flatMap(([target, ref]) => ref === id ? [target as VariableTarget] : []))),
  // インスタンスの上書きと組み合わせの差分での参照も外す。上書きした値があればその値、なければ定義の値で描く。
  (override) => {
    const refs = Object.entries((override.variableRefs ?? {}) as Record<string, unknown>).filter(([, ref]) => ref === id);
    return refs.reduce<InstanceOverride | undefined>((current, [target]) => current && removeOverridePath(current, `variableRefs.${target}`), override);
  });
  return Result.succeed(withVariables(detached, variables.filter((item) => item.id !== id)));
}

/**
 * 要素の属性から変数を参照する。`null` で参照を外し、今の値（既定のテーマの値）を残す。
 * 属性は要素の種類に合うもの（角丸・線の太さ・文字サイズ・フォント）、変数はその属性に合う種類に限る。
 */
export function bindVariable(document: Document, nodeId: string, target: VariableTarget, variableId: string | null): Result.Result<Document, Error> {
  const node = findNode(document, nodeId);
  if (!node) return Result.fail(new Error(`要素が見つかりません: ${nodeId}`));
  if (!variableTargetsOf(node.type).includes(target)) return Result.fail(new Error(`${node.type} は ${target} に変数を参照できません`));
  if (variableId === null) {
    if (node.variableRefs?.[target] === undefined) return Result.succeed(document);
    return updateNode(document, nodeId, (current) => withoutVariableRefs(current, [target]));
  }
  const variable = (document.variables ?? []).find((item) => item.id === variableId);
  if (!variable) return Result.fail(new Error(`変数が見つかりません: ${variableId}`));
  if (variable.type !== TARGET_VARIABLE_TYPE[target]) return Result.fail(new Error(`${target} には${TARGET_VARIABLE_TYPE[target] === "number" ? "数値" : "フォント"}の変数を参照してください`));
  if (target === "fontSize" && variable.type === "number" && [variable.value, ...Object.values(variable.themes ?? {})].some((value) => value <= 0)) return Result.fail(new Error("文字サイズには正の値の変数を参照してください"));
  if (target === "cornerRadius" && "style" in node && "border" in node.style && Object.keys(node.style.border).length > 0) return Result.fail(new Error("辺線と角丸は併用できません"));
  if (node.variableRefs?.[target] === variableId) return Result.succeed(document);
  const bound = updateNode(document, nodeId, (current) => ({ ...current, variableRefs: { ...current.variableRefs, [target]: variableId } }) as DocumentNode);
  return Result.isFailure(bound) ? bound : Result.succeed(syncVariableValues(bound.value));
}
