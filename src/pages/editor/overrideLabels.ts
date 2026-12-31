import type { DocumentNode, NoteNode, VariableTarget } from "@/document/types.ts";

type KeysOfEach<T> = T extends unknown ? keyof T : never;
/** 上書きを持てる要素。メモはコンポーネントの中に置けない。 */
type OverridableNode = Exclude<DocumentNode, NoteNode>;
type StyledNode = Extract<OverridableNode, { style: unknown }>;
/** 上書きできない属性（`OVERRIDE_EXCLUDED_KEYS`）と、中の属性ごとに名前を持つ属性。 */
type UnlabeledKey = "id" | "page" | "type" | "children" | "slot" | "repeat" | "isMask" | "pinnedEdge" | "componentRef" | "overrides" | "slots" | "style" | "variableRefs";

/** 上書きの属性パス。`style` と `variableRefs` は1段下まで。 */
export type OverridePath = Exclude<KeysOfEach<OverridableNode>, UnlabeledKey> | `style.${KeysOfEach<StyledNode["style"]>}` | `variableRefs.${VariableTarget}`;

/** 上書きできる属性の表示名。プロパティの欄と上書きの一覧で使う。属性を足して名前を書き忘れると、型エラーになる。 */
export const OVERRIDE_LABELS: Record<OverridePath, string> = {
  name: "名前", annotation: "注記", visible: "表示", x: "X", y: "Y", width: "W", height: "H", widthConstraint: "幅", heightConstraint: "高さ",
  layoutPositioning: "絶対位置", rotation: "回転", skewX: "横の傾斜", skewY: "縦の傾斜", opacity: "不透明度", blendMode: "描画モード", flipX: "左右に反転", flipY: "上下に反転",
  layoutMode: "並べ方", gap: "間隔", gapRef: "間隔", layoutWrap: "折り返す", rowGap: "行間", gridColumns: "列", gridRowHeight: "行の高さ", padding: "余白", paddingRef: "余白", alignItems: "揃え", justifyContent: "配分", clipContent: "はみ出しを隠す", theme: "テーマ",
  content: "文言", marks: "文言", textStyle: "文字スタイル", "style.fontFamily": "書体", "style.fontSize": "サイズ", "style.fontWeight": "太さ", "style.lineHeight": "行高", "style.letterSpacing": "字間", "style.textAlign": "揃え", "style.writingMode": "組み方向", "style.verticalAlign": "行の位置", "style.maxLines": "最大行数", "style.fontFeatures": "字形",
  "style.color": "色", library: "アイコン", icon: "アイコン", "style.strokeWidth": "線の太さ",
  source: "画像", "style.fit": "フィット", "style.focalPoint": "焦点", "style.filters": "色調整",
  commands: "点", fillRule: "塗りの規則", variant: "組み合わせ",
  "style.fill": "塗り", "style.stroke": "線", "style.border": "線", "style.cornerRadii": "角丸",
  shadows: "影", blur: "全体ぼかし", backdropBlur: "背景ぼかし", grain: "ノイズ", animations: "アニメーション", interactions: "操作",
  // 参照の名前は、参照する欄に合わせる。フォントの変数は書体と太さの組を指す。
  "variableRefs.cornerRadius": "角丸", "variableRefs.strokeWidth": "線", "variableRefs.fontSize": "サイズ", "variableRefs.font": "書体",
};

/** 種類ごとの表示名。テキストの色だけは「文字色」にする。 */
export function overrideLabel(path: OverridePath, type: DocumentNode["type"]): string {
  return path === "style.color" && type === "text" ? "文字色" : OVERRIDE_LABELS[path];
}
