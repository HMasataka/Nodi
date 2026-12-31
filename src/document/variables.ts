import { mapChildGroups } from "@/document/childGroups.ts";
import { mapDocumentNodes } from "@/document/documentNodes.ts";
import { type Document, type DocumentNode, type FontVariable, type NumberVariable, type SharedTextStyle, TEXT_STYLE_FIELDS, type TextStyleField, type TextStyleRefs, type TextStyleUse, type Variable, VARIABLE_TARGETS, type VariableRefs, type VariableTarget } from "@/document/types.ts";

/** 要素の種類ごとに、変数を参照できる属性。 */
const NODE_VARIABLE_TARGETS = {
  frame: ["cornerRadius", "strokeWidth"], rectangle: ["cornerRadius", "strokeWidth"], image: ["cornerRadius"], ellipse: ["strokeWidth"], path: ["strokeWidth"],
  text: ["fontSize", "font"], icon: [], instance: [], note: [],
} as const satisfies Record<DocumentNode["type"], readonly VariableTarget[]>;

export function variableTargetsOf(type: DocumentNode["type"]): readonly VariableTarget[] {
  return NODE_VARIABLE_TARGETS[type];
}

/** 変数を参照できる属性の決まり。`paths` は変数の値を入れる属性パスで、ここを直接変えると参照を外す。`apply` は変数の値を要素に入れる。 */
type VariableTargetRule = { paths: readonly string[] } & (
  | { variableType: "number"; apply(node: DocumentNode, value: number): DocumentNode }
  | { variableType: "font"; apply(node: DocumentNode, value: FontVariable): DocumentNode }
);

/** 属性ごとの決まり。`NODE_VARIABLE_TARGETS` のどの種類にもない属性は `never` になり、足し忘れが型エラーになる。 */
export const VARIABLE_TARGET_RULES: { [Target in VariableTarget]: Target extends (typeof NODE_VARIABLE_TARGETS)[DocumentNode["type"]][number] ? VariableTargetRule : never } = {
  cornerRadius: {
    variableType: "number", paths: ["style.cornerRadii"],
    apply: (node, radius) => node.type === "frame" || node.type === "rectangle" || node.type === "image"
      ? { ...node, style: { ...node.style, cornerRadii: { topLeft: radius, topRight: radius, bottomRight: radius, bottomLeft: radius } } } as typeof node : node,
  },
  strokeWidth: {
    variableType: "number", paths: ["style.stroke.width"],
    apply: (node, width) => (node.type === "frame" || node.type === "rectangle" || node.type === "ellipse" || node.type === "path") && node.style.stroke
      ? { ...node, style: { ...node.style, stroke: { ...node.style.stroke, width } } } as typeof node : node,
  },
  fontSize: {
    variableType: "number", paths: ["style.fontSize"],
    apply: (node, fontSize) => node.type === "text" ? { ...node, style: { ...node.style, fontSize } } : node,
  },
  font: {
    variableType: "font", paths: ["style.fontFamily", "style.fontWeight"],
    apply: (node, { family, weight }) => node.type === "text" ? { ...node, style: { ...node.style, fontFamily: family, fontWeight: weight } } : node,
  },
};

/** 値を直接変えた属性パス（`edited` が true を返すもの）から、変数の参照を外す属性を求める。外さないと、変えた値が描画で変数の値に戻る。 */
export function editedVariableTargets(edited: (path: string) => boolean): VariableTarget[] {
  return VARIABLE_TARGETS.filter((target) => VARIABLE_TARGET_RULES[target].paths.some(edited));
}

/** テーマでの数値の変数の値。既定（最初）のテーマと、値を持たないテーマでは `value` を使う。 */
export function numberVariableValue(variable: NumberVariable, theme: string | undefined, themes: readonly string[]): number {
  return theme === undefined || theme === themes[0] ? variable.value : variable.themes?.[theme] ?? variable.value;
}

/** 参照した変数の値を、要素の属性に当てる。参照先が見つからない・種類が違う属性はそのまま残す。 */
export function applyVariables(node: DocumentNode, variables: readonly Variable[], theme: string | undefined, themes: readonly string[]): DocumentNode {
  const refs = node.variableRefs;
  if (!refs) return node;
  return variableTargetsOf(node.type).reduce((current, target) => {
    const variable = refs[target] === undefined ? undefined : variables.find((item) => item.id === refs[target]);
    const rule = VARIABLE_TARGET_RULES[target];
    if (variable?.type === "number" && rule.variableType === "number") return rule.apply(current, numberVariableValue(variable, theme, themes));
    if (variable?.type === "font" && rule.variableType === "font") return rule.apply(current, variable);
    return current;
  }, node);
}

/** テキストの変数の参照先ごとに、値を入れる文字スタイルの項目。 */
export const TEXT_VARIABLE_FIELDS = { fontSize: ["fontSize"], font: ["fontFamily", "fontWeight"] } as const satisfies Record<keyof TextStyleRefs, readonly TextStyleField[]>;

/** 文字スタイルに従う項目。 */
export function followedTextFields(use: TextStyleUse | undefined): TextStyleField[] {
  return use ? TEXT_STYLE_FIELDS.filter((field) => !use.changed?.includes(field)) : [];
}

/** 要素で直接変えた項目を、文字スタイルに従わない項目に加える。 */
export function withChangedTextFields(node: DocumentNode, fields: readonly TextStyleField[]): DocumentNode {
  if (node.type !== "text" || !node.textStyle || !followedTextFields(node.textStyle).some((field) => fields.includes(field))) return node;
  return { ...node, textStyle: withChangedFields(node.textStyle, fields) };
}

export function withChangedFields({ id, changed = [] }: TextStyleUse, fields: readonly TextStyleField[]): TextStyleUse {
  return { id, changed: TEXT_STYLE_FIELDS.filter((field) => fields.includes(field) || changed.includes(field)) };
}

type References = Pick<Document, "variables" | "themes" | "textStyles">;

/** 文字スタイルの値を、テーマでの変数の値にする。 */
function resolveTextStyle(style: SharedTextStyle, { variables = [], themes = [] }: References, theme: string | undefined): SharedTextStyle {
  const size = variables.find((item) => item.id === style.variableRefs?.fontSize);
  const font = variables.find((item) => item.id === style.variableRefs?.font);
  return { ...style, ...(size?.type === "number" ? { fontSize: numberVariableValue(size, theme, themes) } : {}), ...(font?.type === "font" ? { fontFamily: font.family, fontWeight: font.weight } : {}) };
}

/** 参照している変数と文字スタイルの値を、要素の属性に当てる。 */
function applyReferences(node: DocumentNode, references: References, theme: string | undefined): DocumentNode {
  const applied = applyVariables(node, references.variables ?? [], theme, references.themes ?? []);
  const style = applied.type === "text" && applied.textStyle ? references.textStyles?.find((item) => item.id === applied.textStyle?.id) : undefined;
  if (applied.type !== "text" || !style) return applied;
  const values = resolveTextStyle(style, references, theme);
  return { ...applied, style: { ...applied.style, ...Object.fromEntries(followedTextFields(applied.textStyle).map((field) => [field, values[field]])) } };
}

/** 文書の中の変数と文字スタイルの参照を、フレームのテーマ（最上位では `theme`、省略時は既定のテーマ）での値で置き換えた文書を返す。描画の前に通す。 */
export function resolveDocumentVariables(document: Document, { theme }: { theme?: string } = {}): Document {
  if (!document.variables?.length && !document.textStyles?.length) return document;
  const resolve = (node: DocumentNode, inherited: string | undefined): DocumentNode => {
    const current = node.type === "frame" && node.theme !== undefined ? node.theme : inherited;
    return mapChildGroups(applyReferences(node, document, current), (nodes) => nodes.map((child) => resolve(child, current)));
  };
  return { ...document, children: document.children.map((node) => resolve(node, theme ?? document.themes?.[0])) };
}

/** 格納している値を、コンポーネントの定義の中と文字スタイルも含めて、既定のテーマでの値にそろえる。変数・文字スタイル・参照を変えたあとに通す。 */
export function syncVariableValues(document: Document): Document {
  const synced = document.textStyles ? { ...document, textStyles: document.textStyles.map((style) => resolveTextStyle(style, document, undefined)) } : document;
  return mapDocumentNodes(synced, (node) => applyReferences(node, synced, undefined));
}

/** 参照を外した要素を返す。外す属性がなければ同じ要素を返す。 */
export function withoutVariableRefs(node: DocumentNode, targets: readonly VariableTarget[]): DocumentNode {
  const refs = node.variableRefs;
  if (!refs || !targets.some((target) => target in refs)) return node;
  const rest: VariableRefs = Object.fromEntries(Object.entries(refs).filter(([target]) => !targets.includes(target as VariableTarget)));
  const { variableRefs: _removed, ...plain } = node;
  return (Object.keys(rest).length === 0 ? plain : { ...plain, variableRefs: rest }) as DocumentNode;
}
