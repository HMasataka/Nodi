import type { TreeNode } from "@/document/childGroups.ts";
import { valueAt } from "@/document/overrides.ts";
import { type DocumentNode, type FrameNode, type InstanceOverride, type Repeat, REPEAT_ATTRIBUTES, type RepeatAttribute, type RepeatValue } from "@/document/types.ts";
import { overrideTarget, pointsToDefinitionRoot } from "@/document/overridePath.ts";

const FILL_PATHS: Partial<Record<DocumentNode["type"], "style.fill" | "style.color">> = {
  frame: "style.fill", rectangle: "style.fill", ellipse: "style.fill", path: "style.fill", text: "style.color", icon: "style.color",
};

/** その種類の要素で、行の値を入れられる属性。 */
export function repeatAttributes(type: DocumentNode["type"]): RepeatAttribute[] {
  return REPEAT_ATTRIBUTES.filter((attribute) => attribute === "visible" || (attribute === "content" && type === "text")
    || (attribute === "fill" && type in FILL_PATHS) || (attribute === "variant" && type === "instance"));
}

/** 行の値を入れる、要素の属性のパス。 */
export function repeatPath(type: DocumentNode["type"], attribute: RepeatAttribute): "content" | "visible" | "variant" | "style.fill" | "style.color" {
  return attribute === "fill" ? FILL_PATHS[type] ?? "style.fill" : attribute;
}

/** 行の値の1つを、その値を入れる要素の上書きとして表したもの。 */
export interface RepeatCell<N> { row: number; name: string; key: string; target: N; override: InstanceOverride }

/** 要素に入れる行の値をすべて並べる。コンポーネント自体の組み合わせを選ぶ値は含めない（`rowVariant` で求める）。 */
export function repeatCells<N extends TreeNode<N>>(repeat: Repeat, definitionOf: (componentRef: string) => N | undefined): RepeatCell<N>[] {
  const definition = definitionOf(repeat.componentRef);
  if (!definition) return [];
  const places = new Map(repeat.fields.flatMap(({ name, target: key, attribute }) => {
    const target = key === undefined ? undefined : overrideTarget(definition, key, definitionOf);
    return key !== undefined && target ? [[name, { key, target, path: repeatPath(target.type, attribute) }]] : [];
  }));
  return repeat.rows.flatMap((values, row) => Object.entries(values).flatMap(([name, value]) => {
    const place = places.get(name);
    if (!place) return [];
    const [first, second] = place.path.split(".");
    return [{ row, name, key: place.key, target: place.target, override: second ? { [first]: { [second]: value } } : { [first]: value } }];
  }));
}

/** 行の値を上書きとして `map` で変える。`map` が値を残さなければ、その行からその項目を外す。変更がなければ同じ参照を返す。 */
export function mapRepeatCells(frame: FrameNode, definitionOf: (componentRef: string) => DocumentNode | undefined,
  map: (override: InstanceOverride, key: string) => InstanceOverride | undefined): FrameNode {
  const { repeat } = frame;
  if (!repeat) return frame;
  const attributes = new Map(repeat.fields.map(({ name, attribute }) => [name, attribute]));
  const changed = repeatCells(repeat, definitionOf).flatMap(({ row, name, key, target, override }) => {
    const next = map(override, key);
    return next === override ? [] : [{ row, name, value: valueAt(next, repeatPath(target.type, attributes.get(name)!)) as RepeatValue | undefined }];
  });
  if (changed.length === 0) return frame;
  const rows = repeat.rows.map((values) => ({ ...values }));
  for (const { row, name, value } of changed) {
    if (value === undefined) delete rows[row][name];
    else rows[row][name] = value;
  }
  return { ...frame, repeat: { ...repeat, rows } };
}

/** コンポーネント自体の組み合わせを選ぶ項目の名前。なければ undefined。 */
function variantField(repeat: Repeat): string | undefined {
  return repeat.fields.find((field) => field.target === undefined)?.name;
}

/** 行で選んだ、コンポーネント自体の組み合わせ。選んでいなければ undefined。 */
export function rowVariant(repeat: Repeat, row: Repeat["rows"][number]): Record<string, string> | undefined {
  const name = variantField(repeat);
  return name === undefined ? undefined : row[name] as Record<string, string> | undefined;
}

/** 行で選んだコンポーネント自体の組み合わせを `update` で変える。`undefined` を返した行は選択を外す。 */
export function mapRowVariants(frame: FrameNode, update: (values: Record<string, string>) => Record<string, string> | undefined): FrameNode {
  const name = frame.repeat && variantField(frame.repeat);
  if (!frame.repeat || name === undefined) return frame;
  return { ...frame, repeat: { ...frame.repeat, rows: frame.repeat.rows.map((row) => {
    const { [name]: selected, ...rest } = row;
    const next = selected === undefined ? undefined : update(selected as Record<string, string>);
    return next ? { ...rest, [name]: next } : rest;
  }) } };
}

/** 繰り返しの項目と行の組み立ての間違い。値そのものは、上書きと同じ検証で確かめる。 */
export function repeatIssue<N extends TreeNode<N>>(repeat: Repeat, definitionOf: (componentRef: string) => N | undefined): { path: (string | number)[]; message: string } | null {
  const definition = definitionOf(repeat.componentRef);
  if (!definition) return { path: ["componentRef"], message: `コンポーネント定義が見つかりません: ${repeat.componentRef}` };
  const names = new Set<string>();
  const places = new Set<string>();
  for (const [index, { name, target: key, attribute }] of repeat.fields.entries()) {
    const path = ["fields", index];
    if (names.has(name)) return { path, message: `項目の名前が重複しています: ${name}` };
    names.add(name);
    const place = `${key ?? ""} ${attribute}`;
    if (places.has(place)) return { path, message: `同じ要素の同じ属性に入れる項目が重複しています: ${name}` };
    places.add(place);
    if (key === undefined) {
      if (attribute !== "variant") return { path, message: `target を省けるのは variant だけです: ${name}` };
      continue;
    }
    const target = overrideTarget(definition, key, definitionOf);
    if (!target) return { path: [...path, "target"], message: `項目を入れる要素が見つかりません: ${key}` };
    if (pointsToDefinitionRoot(definition, key, definitionOf)) return { path: [...path, "target"], message: `定義のルートには項目を入れられません: ${key}` };
    if (!repeatAttributes(target.type).includes(attribute)) return { path: [...path, "attribute"], message: `${target.type} には入れられない属性です: ${attribute}` };
  }
  for (const [index, row] of repeat.rows.entries()) {
    const unknown = Object.keys(row).find((name) => !names.has(name));
    if (unknown !== undefined) return { path: ["rows", index, unknown], message: `項目が見つかりません: ${unknown}` };
    const variant: unknown = rowVariant(repeat, row);
    if (variant !== undefined && (typeof variant !== "object" || variant === null)) return { path: ["rows", index], message: "組み合わせは属性名と値の組で指定してください" };
  }
  return null;
}
