import type { BuiltinFontFamily } from "@/document/types.ts";

const BUILTIN_LABELS: Record<BuiltinFontFamily, string> = { default: "標準", system: "システム", serif: "セリフ", monospace: "等幅" };

/** 書体の表示名。組み込みは日本語の名前、埋め込みはファミリ名。 */
export function fontFamilyLabel(family: string): string {
  return (BUILTIN_LABELS as Record<string, string>)[family] ?? family;
}
