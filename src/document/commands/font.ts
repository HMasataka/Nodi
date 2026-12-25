import { Result } from "@praha/byethrow";

import { decodeFontSource, encodeFontSource, readFontFile } from "@/document/fontFile.ts";
import { type Document, type EmbeddedFont, FONT_SOURCE_PATTERN, MAX_FONT_SOURCE_LENGTH } from "@/document/types.ts";
import { fontFamilyNameIssue, fontFamilyUsage, fontVariableUsage } from "@/document/fonts.ts";

/**
 * ttf・otf のフォントファイル（バイト列か data URI）を文書に埋め込む。ファミリ名・太さ・斜体はファイルから読む。
 * 同じファミリ・斜体・太さのフォントがすでにあればエラーにする。
 */
export function addFont(document: Document, file: Uint8Array | string): Result.Result<{ document: Document; font: EmbeddedFont }, Error> {
  const bytes = typeof file === "string" ? decodeFontSource(file) : file;
  if (!bytes) return Result.fail(new Error("フォントデータは base64 の data URI で指定してください"));
  const info = readFontFile(bytes);
  if (Result.isFailure(info)) return info;
  const { family, style, weight, format } = info.value;
  const nameIssue = fontFamilyNameIssue(family);
  if (nameIssue) return Result.fail(new Error(nameIssue));
  const source = encodeFontSource(bytes, format);
  if (source.length > MAX_FONT_SOURCE_LENGTH || !FONT_SOURCE_PATTERN.test(source)) return Result.fail(new Error(`フォントファイルが大きすぎます（data URI で ${MAX_FONT_SOURCE_LENGTH.toLocaleString("ja-JP")} 文字まで）`));
  const fonts = document.fonts ?? [];
  const duplicate = fonts.find((font) => font.family === family && font.style === style && font.weight[0] === weight[0] && font.weight[1] === weight[1]);
  if (duplicate) return Result.fail(new Error(`同じフォントがすでに埋め込まれています: ${family}（${duplicate.id}）`));
  const ids = new Set(fonts.map((font) => font.id));
  let id: string;
  do {
    id = `ft_${crypto.randomUUID()}`;
  } while (ids.has(id));
  const font: EmbeddedFont = { id, family, style, weight, source };
  return Result.succeed({ document: { ...document, fonts: [...fonts, font] }, font });
}

/** 埋め込んだフォントを外す。ファミリの最後のファイルで、そのファミリを使うテキストかフォントの変数があるときはエラーにする（黙って書体を変えない）。 */
export function removeFont(document: Document, id: string): Result.Result<Document, Error> {
  const fonts = document.fonts ?? [];
  const font = fonts.find((item) => item.id === id);
  if (!font) return Result.fail(new Error(`フォントが見つかりません: ${id}`));
  const remaining = fonts.filter((item) => item.id !== id);
  if (!remaining.some((item) => item.family === font.family)) {
    const variables = fontVariableUsage(document, font.family);
    const texts = fontFamilyUsage(document, font.family) - variables;
    const users = [...(texts > 0 ? [`${texts} 個のテキスト`] : []), ...(variables > 0 ? [`${variables} 個のフォントの変数`] : [])];
    if (users.length > 0) return Result.fail(new Error(`${font.family} は ${users.join("と ")}で使われているため外せません。先に書体を変えてください`));
  }
  const { fonts: _fonts, ...rest } = document;
  return Result.succeed(remaining.length > 0 ? { ...rest, fonts: remaining } : rest);
}
