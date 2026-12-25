import { Result } from "@praha/byethrow";

import { mapChildGroups } from "@/document/childGroups.ts";
import { numberVariableIssue } from "@/document/commands/validation.ts";
import { syncVariableValues } from "@/document/variables.ts";
import { collectNodes, findNode, findParent, updateNode } from "@/document/commands/tree.ts";
import { type Document, type DocumentNode, HEX_COLOR_PATTERN, type InstanceOverride, type PaletteColor, type Variable } from "@/document/types.ts";
import { documentOverrides, mapDocumentOverrides, removeOverridePath } from "@/document/overrides.ts";

function frameThemes(document: Document): Set<string> {
  const nodes = [...collectNodes(document.children), ...collectNodes(document.components.map((component) => component.node))];
  // インスタンスの上書きと組み合わせの差分で指定したテーマも、使っているテーマに数える。
  const overrides = documentOverrides(document).flatMap(({ override }) => typeof override.theme === "string" ? [override.theme] : []);
  return new Set([...nodes.flatMap((node) => node.type === "frame" && node.theme !== undefined ? [node.theme] : []), ...overrides]);
}

// パレット色のテーマごとの値から、最初以外のテーマにないキーを外す。空になったら項目ごと省く。
function keepThemeValues(color: PaletteColor, others: Set<string>): PaletteColor {
  if (!color.themes) return color;
  const entries = Object.entries(color.themes).filter(([theme]) => others.has(theme));
  if (entries.length === Object.keys(color.themes).length) return color;
  const { themes: _removed, ...rest } = color;
  return entries.length === 0 ? rest : { ...rest, themes: Object.fromEntries(entries) };
}

// 数値の変数のテーマごとの値も、パレット色と同じく最初以外のテーマのものだけを残す。
function keepVariableThemeValues(variables: Variable[] | undefined, others: Set<string>): Variable[] | undefined {
  return variables?.map((variable) => {
    if (variable.type !== "number" || !variable.themes) return variable;
    const entries = Object.entries(variable.themes).filter(([theme]) => others.has(theme));
    if (entries.length === Object.keys(variable.themes).length) return variable;
    const { themes: _removed, ...rest } = variable;
    return entries.length === 0 ? rest : { ...rest, themes: Object.fromEntries(entries) };
  });
}

function withThemes(document: Document, themes: string[]): Document {
  const { themes: _removed, ...rest } = document;
  return themes.length === 0 ? rest : { ...rest, themes };
}

/**
 * テーマ名の一覧を置き換える。最初のテーマが既定になる。
 * 一覧から外したテーマと新しい最初のテーマの、パレット色の値は外す。フレームが使っているテーマは外せない。
 */
export function setThemes(document: Document, themes: string[]): Result.Result<Document, Error> {
  if (!Array.isArray(themes) || themes.some((theme) => typeof theme !== "string" || theme.trim() === "")) {
    return Result.fail(new Error("テーマ名は空にできません"));
  }
  if (new Set(themes).size !== themes.length) return Result.fail(new Error("テーマ名が重複しています"));
  const used = [...frameThemes(document)].filter((theme) => !themes.includes(theme));
  if (used.length > 0) return Result.fail(new Error(`フレームが使っているテーマは外せません: ${used.join(", ")}`));
  const others = new Set(themes.slice(1));
  const variables = keepVariableThemeValues(document.variables, others);
  return Result.succeed({ ...withThemes(document, themes), palette: document.palette.map((color) => keepThemeValues(color, others)), ...(variables ? { variables } : {}) });
}

/** テーマの名前を変え、パレット色の値とフレームのテーマ指定も新しい名前に付け替える。 */
export function renameTheme(document: Document, from: string, to: string): Result.Result<Document, Error> {
  const themes = document.themes ?? [];
  if (!themes.includes(from)) return Result.fail(new Error(`テーマが見つかりません: ${from}`));
  if (typeof to !== "string" || to.trim() === "") return Result.fail(new Error("テーマ名は空にできません"));
  if (from === to) return Result.succeed(document);
  if (themes.includes(to)) return Result.fail(new Error(`テーマ名が重複しています: ${to}`));
  const renameOverride = (override: InstanceOverride): InstanceOverride => override.theme === from ? { ...override, theme: to } : override;
  const rename = (node: DocumentNode): DocumentNode => mapChildGroups(node.type === "frame" && node.theme === from ? { ...node, theme: to } : node,
    (nodes) => nodes.map(rename));
  return Result.succeed(mapDocumentOverrides({
    ...document,
    themes: themes.map((theme) => theme === from ? to : theme),
    palette: document.palette.map((color) => color.themes && from in color.themes
      ? { ...color, themes: Object.fromEntries(Object.entries(color.themes).map(([theme, value]) => [theme === from ? to : theme, value])) }
      : color),
    children: document.children.map(rename),
    components: document.components.map((component) => ({ ...component, node: rename(component.node) })),
    ...(document.variables ? { variables: document.variables.map((variable) => variable.type === "number" && variable.themes && from in variable.themes
      ? { ...variable, themes: Object.fromEntries(Object.entries(variable.themes).map(([theme, value]) => [theme === from ? to : theme, value])) }
      : variable) } : {}),
  }, renameOverride));
}

/**
 * パレット色の、最初以外のテーマの値を設定する。`null` で値を外し、`color`（最初のテーマの値）を使うようにする。
 * 最初のテーマの値は `setPaletteColor` で変える。
 */
export function setPaletteThemeColor(document: Document, id: string, theme: string, color: string | null): Result.Result<Document, Error> {
  const themes = document.themes ?? [];
  const target = document.palette.find((item) => item.id === id);
  if (!target) return Result.fail(new Error(`パレットの色が見つかりません: ${id}`));
  if (!themes.includes(theme)) return Result.fail(new Error(`テーマが見つかりません: ${theme}`));
  if (themes[0] === theme) return Result.fail(new Error(`最初のテーマの値はパレットの色そのものを変えてください: ${theme}`));
  if (color !== null && (typeof color !== "string" || !HEX_COLOR_PATTERN.test(color))) {
    return Result.fail(new Error("色は #RRGGBB または #RRGGBBAA 形式で指定してください"));
  }
  if ((target.themes?.[theme] ?? null) === color) return Result.succeed(document);
  const values = { ...target.themes };
  if (color === null) delete values[theme];
  else values[theme] = color;
  const { themes: _removed, ...rest } = target;
  const updated: PaletteColor = Object.keys(values).length === 0 ? rest : { ...rest, themes: values };
  return Result.succeed({ ...document, palette: document.palette.map((item) => item.id === id ? updated : item) });
}

/** フレームのテーマを指定する。`null` で指定を外し、親のテーマ（最上位では最初のテーマ）に従わせる。 */
export function setFrameTheme(document: Document, id: string, theme: string | null): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  if (node.type !== "frame") return Result.fail(new Error("テーマはフレームにだけ指定できます"));
  if (theme !== null && !(document.themes ?? []).includes(theme)) return Result.fail(new Error(`テーマが見つかりません: ${theme}`));
  if ((node.theme ?? null) === theme) return Result.succeed(document);
  return updateNode(document, id, (current) => {
    if (current.type !== "frame") return current;
    const { theme: _removed, ...rest } = current;
    return theme === null ? rest : { ...rest, theme };
  });
}

/** 追加するテーマの名前。「テーマ 1」から順に、使われていない番号を選ぶ。 */
export function nextThemeName(themes: readonly string[]): string {
  let number = 1;
  while (themes.includes(`テーマ ${number}`)) number++;
  return `テーマ ${number}`;
}

/** テーマを末尾に足す。最初のテーマなら既定になり、パレット色の値はそのまま既定のテーマの値になる。 */
export function addTheme(document: Document, name: string = nextThemeName(document.themes ?? [])): Result.Result<{ document: Document; theme: string }, Error> {
  const added = setThemes(document, [...(document.themes ?? []), name]);
  return Result.isFailure(added) ? added : Result.succeed({ document: added.value, theme: name });
}

/**
 * テーマを外す。そのテーマを指定していたフレームは親のテーマに従わせ、パレット色のそのテーマの値も外す。
 * 既定（最初）のテーマを外すときは次のテーマが既定になり、その値（なければ今の既定の値）をパレット色と数値の変数そのものの値にする。
 */
export function removeTheme(document: Document, theme: string): Result.Result<Document, Error> {
  const themes = document.themes ?? [];
  if (!themes.includes(theme)) return Result.fail(new Error(`テーマが見つかりません: ${theme}`));
  const rest = themes.filter((item) => item !== theme);
  const promoted = themes[0] === theme ? rest[0] : undefined;
  const clear = (node: DocumentNode): DocumentNode => {
    if (node.type !== "frame" || node.theme !== theme) return mapChildGroups(node, (nodes) => nodes.map(clear));
    const { theme: _removed, ...frame } = node;
    return mapChildGroups(frame, (nodes) => nodes.map(clear));
  };
  const palette = document.palette.map((color) => {
    const value = promoted === undefined ? color.color : color.themes?.[promoted] ?? color.color;
    return value === color.color ? color : { ...color, color: value };
  });
  const variables: Variable[] = [];
  for (const variable of document.variables ?? []) {
    const value = variable.type !== "number" || promoted === undefined ? undefined : variable.themes?.[promoted];
    if (variable.type !== "number" || value === undefined || value === variable.value) { variables.push(variable); continue; }
    const issue = numberVariableIssue(document, variable.id, value);
    if (issue) return Result.fail(new Error(`${variable.name}: ${issue}`));
    variables.push({ ...variable, value });
  }
  // インスタンスの上書きと組み合わせの差分でそのテーマを指定していたフレームも、親のテーマに従わせる。
  const clearOverride = (override: InstanceOverride): InstanceOverride | undefined => override.theme === theme ? removeOverridePath(override, "theme") : override;
  const updated = setThemes(mapDocumentOverrides({ ...document, palette, ...(document.variables ? { variables } : {}), children: document.children.map(clear),
    components: document.components.map((component) => ({ ...component, node: clear(component.node) })) }, clearOverride), rest);
  // 既定のテーマが変わると数値の変数の値も変わるので、格納している値をそろえる。
  return Result.isFailure(updated) ? updated : Result.succeed(syncVariableValues(updated.value));
}

/** 要素がテーマを指定しないときに従うテーマ。祖先のフレームの指定をたどり、なければ既定（最初）のテーマ。テーマがなければ undefined。 */
export function inheritedTheme(document: Document, id: string): string | undefined {
  let parent = findParent(document, id);
  while (parent) {
    if (parent.type === "frame" && parent.theme !== undefined) return parent.theme;
    parent = findParent(document, parent.id);
  }
  return document.themes?.[0];
}
