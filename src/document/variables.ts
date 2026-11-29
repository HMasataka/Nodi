import { mapChildGroups } from "@/document/childGroups.ts";
import type { Document, DocumentNode, NumberVariable, Variable, VariableRefs, VariableTarget, VariableType } from "@/document/types.ts";

/** 属性が参照できる変数の種類。 */
export const TARGET_VARIABLE_TYPE: Record<VariableTarget, VariableType> = { cornerRadius: "number", strokeWidth: "number", fontSize: "number", font: "font" };

/** 要素の種類ごとに、変数を参照できる属性。 */
export function variableTargetsOf(type: DocumentNode["type"]): readonly VariableTarget[] {
  switch (type) {
    case "frame": case "rectangle": return ["cornerRadius", "strokeWidth"];
    case "image": return ["cornerRadius"];
    case "ellipse": case "path": return ["strokeWidth"];
    case "text": return ["fontSize", "font"];
    default: return [];
  }
}

/** テーマでの数値の変数の値。既定（最初）のテーマと、値を持たないテーマでは `value` を使う。 */
export function numberVariableValue(variable: NumberVariable, theme: string | undefined, themes: readonly string[]): number {
  return theme === undefined || theme === themes[0] ? variable.value : variable.themes?.[theme] ?? variable.value;
}

/** 参照した変数の値を、要素の属性に当てる。参照先が見つからない・種類が違う属性はそのまま残す。 */
export function applyVariables(node: DocumentNode, variables: readonly Variable[], theme: string | undefined, themes: readonly string[]): DocumentNode {
  const refs = node.variableRefs;
  if (!refs) return node;
  const find = <T extends VariableType>(target: VariableTarget, type: T) => {
    const id = refs[target];
    const variable = id === undefined ? undefined : variables.find((item) => item.id === id);
    return variable?.type === type ? variable as Extract<Variable, { type: T }> : undefined;
  };
  const number = (target: VariableTarget) => { const variable = find(target, "number"); return variable ? numberVariableValue(variable, theme, themes) : undefined; };
  let next = node;
  const radius = number("cornerRadius");
  if (radius !== undefined && (next.type === "frame" || next.type === "rectangle" || next.type === "image")) {
    next = { ...next, style: { ...next.style, cornerRadii: { topLeft: radius, topRight: radius, bottomRight: radius, bottomLeft: radius } } } as typeof next;
  }
  const strokeWidth = number("strokeWidth");
  if (strokeWidth !== undefined && (next.type === "frame" || next.type === "rectangle" || next.type === "ellipse" || next.type === "path") && next.style.stroke) {
    next = { ...next, style: { ...next.style, stroke: { ...next.style.stroke, width: strokeWidth } } } as typeof next;
  }
  if (next.type === "text") {
    const fontSize = number("fontSize");
    const font = find("font", "font");
    if (fontSize !== undefined || font) next = { ...next, style: { ...next.style, ...(fontSize === undefined ? {} : { fontSize }), ...(font ? { fontFamily: font.family, fontWeight: font.weight } : {}) } };
  }
  return next;
}

/**
 * 文書の中の参照を、フレームのテーマ（最上位では既定のテーマ）での変数の値で置き換えた文書を返す。描画の前に通す。
 * `includeComponents` を渡すと、コンポーネントの定義の中も既定のテーマで置き換える（格納する値をそろえるとき）。
 */
export function resolveDocumentVariables(document: Document, { includeComponents = false, theme }: { includeComponents?: boolean; theme?: string | null } = {}): Document {
  const variables = document.variables ?? [];
  if (variables.length === 0) return document;
  const themes = document.themes ?? [];
  const resolve = (node: DocumentNode, inherited: string | undefined): DocumentNode => {
    const current = theme === null ? undefined : node.type === "frame" && node.theme !== undefined ? node.theme : inherited;
    return mapChildGroups(applyVariables(node, variables, current, themes), (nodes) => nodes.map((child) => resolve(child, current)));
  };
  const top = theme === null ? undefined : theme ?? themes[0];
  return { ...document, children: document.children.map((node) => resolve(node, top)),
    ...(includeComponents ? { components: document.components.map((component) => ({ ...component, node: resolve(component.node, top) })) } : {}) };
}

/** 格納している値を、既定のテーマでの変数の値にそろえる。変数や参照を変えたあとに通す。 */
export function syncVariableValues(document: Document): Document {
  return resolveDocumentVariables(document, { includeComponents: true, theme: null });
}

/** 参照を外した要素を返す。外す属性がなければ同じ要素を返す。 */
export function withoutVariableRefs(node: DocumentNode, targets: readonly VariableTarget[]): DocumentNode {
  const refs = node.variableRefs;
  if (!refs || !targets.some((target) => target in refs)) return node;
  const rest: VariableRefs = Object.fromEntries(Object.entries(refs).filter(([target]) => !targets.includes(target as VariableTarget)));
  const { variableRefs: _removed, ...plain } = node;
  return (Object.keys(rest).length === 0 ? plain : { ...plain, variableRefs: rest }) as DocumentNode;
}

/** 変数を参照している箇所の数。 */
export function variableUsage(document: Document, id: string): number {
  const count = (node: DocumentNode): number => Object.values(node.variableRefs ?? {}).filter((ref) => ref === id).length
    + (node.type === "frame" ? node.children.reduce((sum, child) => sum + count(child), 0) : 0)
    + (node.type === "instance" ? Object.values(node.slots ?? {}).flat().reduce((sum, child) => sum + count(child), 0) : 0);
  return document.children.reduce((sum, node) => sum + count(node), 0) + document.components.reduce((sum, component) => sum + count(component.node), 0);
}
