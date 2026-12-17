import { mergeOverrides } from "@/document/overrides.ts";
import type { ComponentDefinition, DocumentNode, InstanceOverride, TextNode } from "@/document/types";
import { OVERRIDE_PATH_SEPARATOR, scopedOverrides } from "@/document/overridePath.ts";

import { Icon } from "@/pages/editor/components/atoms/Icon";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";


/** 上書きできる要素。`inner` は入れ子のインスタンスから受けた上書き、`inAutoLayout` は定義の中で親が自動レイアウトのフレームか。 */
export interface OverrideTarget { key: string; label: string; node: DocumentNode; inner?: InstanceOverride; inAutoLayout: boolean }
interface OverrideText { key: string; label: string; text: TextNode; base: string }

// 上書きできる要素を集める。入れ子のインスタンスの中は `インスタンスID/子のID` のキーで指し、名前を「Legend › ラベル」のように出す。
// 入れ子のインスタンス自身の上書きは、その中の要素の既定値（inner）として扱う。
export function overrideTargets(node: DocumentNode, components: readonly ComponentDefinition[], prefix = "", labels: string[] = [],
  inner: Record<string, InstanceOverride> = {}, stack: ReadonlySet<string> = new Set(), inAutoLayout = false): OverrideTarget[] {
  const self: OverrideTarget = { key: prefix + node.id, label: [...labels, node.name].join(" › "), node, inner: inner[node.id], inAutoLayout };
  if (node.type === "frame") {
    const parentLayout = node.layoutMode !== "none";
    return [self, ...node.children.flatMap((child) => overrideTargets(child, components, prefix, labels, inner, stack, parentLayout))];
  }
  if (node.type !== "instance" || stack.has(node.componentRef)) return [self];
  const definition = components.find((component) => component.id === node.componentRef);
  if (!definition) return [self];
  const merged: Record<string, InstanceOverride> = { ...node.overrides };
  for (const [key, value] of Object.entries(scopedOverrides(inner, node.id))) merged[key] = mergeOverrides(merged[key] ?? {}, value);
  return [self, ...overrideTargets(definition.node, components, prefix + node.id + OVERRIDE_PATH_SEPARATOR, [...labels, node.name], merged, new Set([...stack, node.componentRef]))];
}

/** 文言を上書きできるテキストの一覧。 */
export function overrideTexts(node: DocumentNode, components: readonly ComponentDefinition[]): OverrideText[] {
  return overrideTargets(node, components).flatMap(({ key, label, node: target, inner }) =>
    target.type === "text" ? [{ key, label, text: target, base: typeof inner?.content === "string" ? inner.content : target.content }] : []);
}

/** 上書きしている属性パスの一覧（`style` の中は1段下まで）。 */
export function overriddenPaths(override: InstanceOverride | undefined): string[] {
  return Object.entries(override ?? {}).flatMap(([key, value]) =>
    key === "style" && typeof value === "object" && value !== null ? Object.keys(value).map((name) => `style.${name}`) : [key]);
}

// 上書きしている属性パスの表示名。ここにない属性はパスのまま出す。
const OVERRIDE_LABELS: Record<string, string> = {
  "style.fill": "塗り", "style.stroke": "線", "style.color": "色", source: "画像", width: "幅", height: "高さ", visible: "表示", opacity: "不透明度",
  "style.cornerRadii": "角丸", layoutMode: "並べ方", padding: "余白", gap: "間隔", alignItems: "揃え", justifyContent: "配置",
  "style.fontSize": "文字サイズ", "style.fontWeight": "太さ", "style.fontFamily": "書体", "style.lineHeight": "行高", "style.letterSpacing": "字間", "style.textAlign": "文字揃え", icon: "アイコン",
  x: "X", y: "Y", rotation: "回転", layoutPositioning: "自由配置", shadows: "影", blur: "ぼかし", "style.border": "辺の線", name: "名前", annotation: "注記",
};

/** 文言以外に上書きしている属性の一覧。キーごとに、名前と属性名を返す。 */
export function overriddenAttributes(node: DocumentNode, components: readonly ComponentDefinition[], overrides: Record<string, InstanceOverride>) {
  const labels = new Map(overrideTargets(node, components).map(({ key, label }) => [key, label]));
  return Object.entries(overrides).flatMap(([key, override]) => {
    // 文言と表示は専用の行で扱うので、ここには並べない。
    const names = overriddenPaths(override).flatMap((path) => path === "content" || path === "visible" ? [] : [OVERRIDE_LABELS[path] ?? path]);
    return names.length === 0 ? [] : [{ key, label: labels.get(key) ?? key, names }];
  });
}

interface InstanceOverridesProps {
  node: DocumentNode;
  overrides: Record<string, InstanceOverride>;
  components?: readonly ComponentDefinition[];
  /** 行を押したときに、その要素を上書きの状態で開く。 */
  onOpen(key: string): void;
  /** 定義のルートを常に並べる（組み合わせの差分はルートの見た目も変えるため）。 */
  includeRoot?: boolean;
}

/** 要素ごとに、上書きしている属性の名前（文言・文字色など）。表示は「要素の表示」で扱うので含めない。 */
export function overrideSummary(override: InstanceOverride | undefined, type: DocumentNode["type"]): string[] {
  return overriddenPaths(override).flatMap((path) =>
    path === "visible" ? [] : path === "content" ? ["文言"] : path === "style.color" ? [type === "text" ? "文字色" : "色"] : [OVERRIDE_LABELS[path] ?? path]);
}

// インスタンスの「上書き」の行。定義の要素を順に並べ、上書きしている属性の名前を添え、押すとその要素を上書きの状態で開く。
// 定義のルートはインスタンス自身のプロパティで編集するので、上書きを持つときだけ並べる（外せるように）。
export function InstanceOverrides({ node, overrides, components = [], onOpen, includeRoot = false }: InstanceOverridesProps) {
  const [root, ...rest] = overrideTargets(node, components);
  const targets = includeRoot || overrides[root.key] ? [root, ...rest] : rest;
  return <div className="override-rows">
    {targets.map(({ key, label, node: target }) => {
      const summary = overrideSummary(overrides[key], target.type);
      return <button key={key} type="button" className={`override-row${summary.length > 0 ? " is-overridden" : ""}`} onClick={() => onOpen(key)}>
        <span className="override-row-name" title={label}>{label}</span>
        <span className="override-row-summary">{summary.join("・")}</span>
        <Icon name="chevronRight" />
      </button>;
    })}
  </div>;
}

/** 上書きの状態で開く要素。key・名前・定義の要素・入れ子のインスタンスから受けた値。 */
export function overrideTargetOf(node: DocumentNode, components: readonly ComponentDefinition[], key: string): OverrideTarget | undefined {
  return overrideTargets(node, components).find((target) => target.key === key);
}

export interface VisibilityTarget { key: string; label: string; base: boolean; visible: boolean; overridden: boolean }

/** 参照元の要素（ルートを除く）ごとの表示。`base` は参照元（入れ子の上書きを含む）の値、`visible` は上書きを反映した値。 */
export function visibilityTargets(node: DocumentNode, components: readonly ComponentDefinition[], overrides: Record<string, InstanceOverride>): VisibilityTarget[] {
  return overrideTargets(node, components).slice(1).map(({ key, label, node: target, inner }) => {
    const base = typeof inner?.visible === "boolean" ? inner.visible : target.visible;
    const own = typeof overrides[key]?.visible === "boolean" ? overrides[key].visible as boolean : undefined;
    return { key, label, base, visible: own ?? base, overridden: own !== undefined };
  });
}

/** 目を押したときの変更。参照元と同じ値に戻るなら上書きを外し、そうでなければ反対の値で上書きする。 */
export function nextVisibility(item: VisibilityTarget): "reset" | InstanceOverride {
  return item.overridden && !item.visible === item.base ? "reset" : { visible: !item.visible };
}

interface VisibilityOverridesProps {
  node: DocumentNode;
  overrides: Record<string, InstanceOverride>;
  components?: readonly ComponentDefinition[];
  onSetOverride(childId: string, patch: InstanceOverride): void;
  onResetVisibility(childId: string): void;
}

// インスタンスの要素の表示。参照元のツリーの順に並べ、右端の目で切り換える。上書きした行には戻すを出し、
// コンポーネントで隠したままの要素は名前を薄くする。参照元と同じ値に戻す切り換えは、上書きを外して行う。
export function VisibilityOverrides({ node, overrides, components = [], onSetOverride, onResetVisibility }: VisibilityOverridesProps) {
  const targets = visibilityTargets(node, components, overrides);
  return <div className="override-rows">
    {targets.map((item) => <div key={item.key} className={`visibility-row${!item.base && !item.visible ? " is-hidden-in-component" : ""}${item.overridden ? " is-overridden" : ""}`}>
      <span className="visibility-row-name" title={item.label}>{item.label}</span>
      {item.overridden && <IconButton icon="reset" label={`${item.label}の表示を元に戻す`} onClick={() => onResetVisibility(item.key)} />}
      <IconButton icon={item.visible ? "eye" : "eyeOff"} label={item.visible ? `${item.label}を隠す` : `${item.label}を表示する`}
        onClick={() => { const next = nextVisibility(item); if (next === "reset") onResetVisibility(item.key); else onSetOverride(item.key, next); }} />
    </div>)}
  </div>;
}
