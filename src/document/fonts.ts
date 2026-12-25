import { childNodes } from "@/document/childGroups.ts";
import { overrideValueAt } from "@/document/overrides.ts";
import { type BuiltinFontFamily, type Document, type DocumentNode, type EmbeddedFont, TEXT_FONT_FAMILIES } from "@/document/types.ts";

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

function visitTexts(nodes: readonly DocumentNode[], visit: (family: string) => void) {
  for (const node of nodes) {
    if (node.type === "text") visit(node.style.fontFamily);
    if (node.type === "instance") {
      for (const override of Object.values(node.overrides)) {
        const family = overrideValueAt(override, "style.fontFamily");
        if (typeof family === "string") visit(family);
      }
    }
    visitTexts(childNodes(node), visit);
  }
}

/** その書体を指すフォントの変数の数。 */
export function fontVariableUsage(document: Document, family: string): number {
  return (document.variables ?? []).filter((variable) => variable.type === "font" && variable.family === family).length;
}

/** その書体を使っている箇所の数。テキスト（コンポーネントの定義・組み合わせの差分とインスタンスの上書きを含む）と、フォントの変数を数える。 */
export function fontFamilyUsage(document: Document, family: string): number {
  let count = fontVariableUsage(document, family);
  const visit = (used: string) => { if (used === family) count += 1; };
  visitTexts(document.children, visit);
  visitTexts(document.components.map((component) => component.node), visit);
  for (const component of document.components) {
    for (const variant of component.variants ?? []) {
      for (const override of Object.values(variant.overrides)) {
        const used = overrideValueAt(override, "style.fontFamily");
        if (typeof used === "string") visit(used);
      }
    }
  }
  return count;
}
