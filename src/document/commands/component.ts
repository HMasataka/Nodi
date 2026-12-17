import { Result } from "@praha/byethrow";

import { mapChildGroups } from "@/document/childGroups.ts";
import { OVERRIDE_PATH_SEPARATOR } from "@/document/overridePath.ts";
import { validateName } from "@/document/commands/validation.ts";
import { collectNodes, findNode } from "@/document/commands/tree.ts";
import { type ComponentDefinition, type ComponentVariant, type Document, type DocumentNode } from "@/document/types.ts";

function uniqueId(prefix: string, used: Set<string>): string {
  let id: string;
  do {
    id = `${prefix}${crypto.randomUUID()}`;
  } while (used.has(id));
  used.add(id);
  return id;
}

function copyTree(node: DocumentNode, used: Set<string>, copied = new Map<string, string>()): DocumentNode {
  const id = uniqueId("nd_", used);
  copied.set(node.id, id);
  return mapChildGroups({ ...node, id }, (nodes) => nodes.map((child) => copyTree(child, used, copied)));
}

// 組み合わせの差分のキーの先頭の段（定義の中の要素）を、複製した要素の ID に付け替える。入れ子の先は別の定義なので変えない。
function copyVariants(variants: ComponentVariant[], copied: Map<string, string>): ComponentVariant[] {
  return variants.map((variant) => ({ values: { ...variant.values }, overrides: Object.fromEntries(Object.entries(variant.overrides).map(([key, override]) => {
    const [head, ...rest] = key.split(OVERRIDE_PATH_SEPARATOR);
    return [[copied.get(head) ?? head, ...rest].join(OVERRIDE_PATH_SEPARATOR), override];
  })) }));
}

export function createComponent(
  document: Document,
  input: { sourceId: string; name: string },
): Result.Result<{ document: Document; component: ComponentDefinition }, Error> {
  const name = validateName(input.name);
  if (Result.isFailure(name)) return name;
  const source = findNode(document, input.sourceId);
  if (!source) return Result.fail(new Error(`要素が見つかりません: ${input.sourceId}`));
  if (source.type !== "frame") return Result.fail(new Error("コンポーネントはフレームと子要素から作成してください"));
  const used = new Set(collectNodes(document.children).map((node) => node.id));
  for (const component of document.components) used.add(component.id);
  const component: ComponentDefinition = { id: uniqueId("cp_", used), name: input.name, node: copyTree(source, used) };
  return Result.succeed({ document: { ...document, components: [...document.components, component] }, component });
}

export function renameComponent(document: Document, id: string, name: string): Result.Result<Document, Error> {
  const validated = validateName(name);
  if (Result.isFailure(validated)) return validated;
  const target = document.components.find((component) => component.id === id);
  if (!target) return Result.fail(new Error(`コンポーネントが見つかりません: ${id}`));
  if (target.name === name) return Result.succeed(document);
  return Result.succeed({ ...document, components: document.components.map((component) => component.id === id ? { ...component, name } : component) });
}

export function removeComponent(document: Document, id: string): Result.Result<Document, Error> {
  if (!document.components.some((component) => component.id === id)) return Result.fail(new Error(`コンポーネントが見つかりません: ${id}`));
  if (componentInUse(document, id)) return Result.fail(new Error("使用中のコンポーネントは削除できません。インスタンスを切り離すか削除してください"));
  return Result.succeed({ ...document, components: document.components.filter((component) => component.id !== id) });
}

function componentInUse(document: Document, componentId: string): boolean {
  function visit(nodes: DocumentNode[]): boolean {
    return nodes.some((node) => {
      if (node.type === "instance" && node.componentRef === componentId) return true;
      return node.type === "frame" && visit(node.children);
    });
  }
  if (visit(document.children)) return true;
  return document.components.some((component) => visit([component.node]));
}

export function duplicateComponent(document: Document, id: string): Result.Result<{ document: Document; component: ComponentDefinition }, Error> {
  const source = document.components.find((component) => component.id === id);
  if (!source) return Result.fail(new Error(`コンポーネントが見つかりません: ${id}`));
  const names = new Set(document.components.map((component) => component.name));
  let name = `${source.name} のコピー`;
  let number = 2;
  while (names.has(name)) name = `${source.name} のコピー ${number++}`;
  const used = new Set(document.components.map((component) => component.id));
  const copied = new Map<string, string>();
  const component: ComponentDefinition = { id: uniqueId("cp_", used), name, node: copyTree(source.node, used, copied),
    ...(source.properties ? { properties: source.properties.map((property) => ({ name: property.name, values: [...property.values] })) } : {}),
    ...(source.variants ? { variants: copyVariants(source.variants, copied) } : {}) };
  return Result.succeed({ document: { ...document, components: [...document.components, component] }, component });
}
