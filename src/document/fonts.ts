import { documentNodes } from "@/document/documentNodes.ts";
import { type BuiltinFontFamily, type Document, type EmbeddedFont, FONT_WEIGHTS, TEXT_FONT_FAMILIES, type TextMark } from "@/document/types.ts";
import { documentOverrides, valueAt } from "@/document/overrides.ts";

/** 文字の太さが指定できる値でないときの説明。 */
export const FONT_WEIGHT_ISSUE = "文字の太さは 100 から 900 までの 100 刻みで指定してください";

/** 文字の太さとして指定できる値か。 */
export function isFontWeight(value: unknown): value is number {
  return (FONT_WEIGHTS as readonly unknown[]).includes(value);
}

/** 組み込みの書体の名前か。 */
export function isBuiltinFontFamily(family: string): family is BuiltinFontFamily {
  return (TEXT_FONT_FAMILIES as readonly string[]).includes(family);
}

/**
 * 埋め込むフォントのファミリ名に使えないなら、その理由を返す。組み込みの書体の名前と紛れる名前と、
 * CSS のフォント名に入れられない文字（引用符・バックスラッシュ・改行）は使えない。
 */
export function fontFamilyNameIssue(family: string): string | null {
  if (family.trim() === "" || family !== family.trim()) return "ファミリ名は前後に空白のない文字列で指定してください";
  if (TEXT_FONT_FAMILIES.some((name) => name === family.toLowerCase())) return `組み込みの書体と同じ名前は使えません: ${family}`;
  if (/["\\\n\r]/.test(family)) return `ファミリ名に使えない文字が含まれています: ${family}`;
  return null;
}

/** 文書に埋め込んだフォントのファミリ名（登録順、重複なし）。 */
export function embeddedFontFamilies(fonts: readonly EmbeddedFont[] | undefined): string[] {
  return [...new Set((fonts ?? []).map((font) => font.family))];
}

/** テキストの書体として使える名前か（組み込みの書体か、埋め込んだフォントのファミリ名）。 */
export function knownFontFamily(fonts: readonly EmbeddedFont[] | undefined, family: string): boolean {
  return isBuiltinFontFamily(family) || (fonts ?? []).some((font) => font.family === family);
}

/** 編集画面と PNG が、埋め込んだフォントを登録する CSS のフォント名。OS の同名のフォントと紛れないよう接頭辞を付ける。 */
export function embeddedFontCssName(family: string): string {
  return `Nodi Embedded ${family}`;
}

/** data URI に入っているフォントデータのバイト数。 */
export function fontByteLength(source: string): number {
  const base64 = source.slice(source.indexOf(",") + 1);
  const padding = base64.slice(-2).split("=").length - 1;
  return Math.floor(base64.length * 3 / 4) - padding;
}

/** その書体を指すフォントの変数の数。 */
export function fontVariableUsage(document: Document, family: string): number {
  return (document.variables ?? []).filter((variable) => variable.type === "font" && variable.family === family).length;
}

/** その書体を指す文字スタイルの数。 */
export function fontTextStyleUsage(document: Document, family: string): number {
  return (document.textStyles ?? []).filter((style) => style.fontFamily === family).length;
}

/** その書体を使っている箇所の数。テキスト（一部だけに使うもの、コンポーネントの定義・組み合わせの差分とインスタンスの上書きを含む）と、フォントの変数、文字スタイルを数える。 */
export function fontFamilyUsage(document: Document, family: string): number {
  const inMarks = (marks: readonly TextMark[] | undefined) => marks?.some((mark) => mark.fontFamily === family) === true;
  const texts = documentNodes(document).filter((node) => node.type === "text" && (node.style.fontFamily === family || inMarks(node.marks)));
  const overrides = documentOverrides(document).filter(({ override }) =>
    valueAt(override, "style.fontFamily") === family || inMarks(valueAt(override, "marks") as TextMark[] | undefined));
  return texts.length + overrides.length + fontVariableUsage(document, family) + fontTextStyleUsage(document, family);
}

/** フォントファイルをファミリごとにまとめる（文書の順）。 */
export function fontFamiliesOf(fonts: readonly EmbeddedFont[]): { family: string; files: EmbeddedFont[] }[] {
  const groups: { family: string; files: EmbeddedFont[] }[] = [];
  for (const font of fonts) {
    const group = groups.find((item) => item.family === font.family);
    if (group) group.files.push(font);
    else groups.push({ family: font.family, files: [font] });
  }
  return groups;
}
