import { overrideValueAt } from "@/document/overrides.ts";
import type { DocumentNode, InstanceOverride } from "@/document/types";

/** 上書きの画面が扱う属性。上書きそのものは要素と同じ形の差分で、ここでは画面の欄と差分の属性パスを対応させる。 */
export type EditorOverrideKey = "content" | "fill" | "stroke" | "color" | "source" | "width" | "height" | "visible" | "opacity" | "cornerRadii"
  | "layoutMode" | "padding" | "gap" | "alignItems" | "justifyContent" | "fontSize" | "fontWeight" | "fontFamily" | "lineHeight" | "letterSpacing" | "textAlign" | "icon" | "annotation";

const COMMON_KEYS = ["width", "height", "visible", "opacity", "annotation"] as const;
const SHAPE_KEYS = ["fill", "stroke"] as const;
const TEXT_STYLE_KEYS = ["fontSize", "fontWeight", "fontFamily", "lineHeight", "letterSpacing", "textAlign"] as const;
const FRAME_LAYOUT_KEYS = ["layoutMode", "padding", "gap", "alignItems", "justifyContent"] as const;

/** 要素の種類ごとに、上書きの画面に並べる属性。 */
export const EDITOR_OVERRIDE_KEYS: Record<DocumentNode["type"], readonly EditorOverrideKey[]> = {
  text: [...COMMON_KEYS, "content", "color", ...TEXT_STYLE_KEYS],
  image: [...COMMON_KEYS, "source", "cornerRadii"],
  rectangle: [...COMMON_KEYS, ...SHAPE_KEYS, "cornerRadii"],
  ellipse: [...COMMON_KEYS, ...SHAPE_KEYS],
  path: [...COMMON_KEYS, ...SHAPE_KEYS],
  icon: [...COMMON_KEYS, "icon", "color"],
  frame: [...COMMON_KEYS, ...SHAPE_KEYS, "cornerRadii", ...FRAME_LAYOUT_KEYS],
  instance: [...COMMON_KEYS],
  note: [],
};

const STYLE_KEYS = new Set<EditorOverrideKey>(["fill", "stroke", "color", "cornerRadii", ...TEXT_STYLE_KEYS]);

/** 欄に対応する、上書きの差分の属性パス。 */
export function editorOverridePath(key: EditorOverrideKey): string {
  return STYLE_KEYS.has(key) ? `style.${key}` : key;
}

/** 要素での欄の値。 */
export function editorNodeValue(node: DocumentNode, key: EditorOverrideKey): unknown {
  return overrideValueAt(node as unknown as InstanceOverride, editorOverridePath(key));
}

/** 欄を上書きしているか。 */
export function isEditorOverridden(override: InstanceOverride | undefined, key: EditorOverrideKey): boolean {
  return overrideValueAt(override, editorOverridePath(key)) !== undefined;
}

/**
 * 欄の値から上書きの差分を作る。線は欄に見えている値で丸ごと決めるので、属性ごとに重なる差分でも前の上書きが残らないよう、
 * 実線（破線なし）とパスの既定の端・角も明示する。
 */
export function editorOverridePatch(node: DocumentNode, key: EditorOverrideKey, value: unknown): InstanceOverride {
  let next = value;
  if (key === "stroke" && typeof value === "object" && value !== null) {
    const stroke = value as Record<string, unknown>;
    next = { ...stroke, dash: stroke.dash ?? null, ...(node.type === "path" ? { cap: stroke.cap ?? "butt", join: stroke.join ?? "miter" } : {}) };
  }
  return STYLE_KEYS.has(key) ? { style: { [key]: next } } : { [key]: next };
}

/** 上書きしている属性パスの一覧（`style` の中は1段下まで）。 */
export function overriddenPaths(override: InstanceOverride | undefined): string[] {
  return Object.entries(override ?? {}).flatMap(([key, value]) =>
    key === "style" && typeof value === "object" && value !== null ? Object.keys(value).map((name) => `style.${name}`) : [key]);
}
