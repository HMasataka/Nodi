import { Result } from "@praha/byethrow";
import { fontCharacters, readCharacters } from "@/document/fontCharacters.ts";
import { type FontSubsetter, keptCharacters, subsetIssue } from "@/document/fontSubset.ts";

import { newItemId } from "@/document/commands/naming.ts";
import { decodeFontSource, encodeFontSource, readFontFile } from "@/document/fontFile.ts";
import { type Document, type EmbeddedFont, FONT_SOURCE_PATTERN, MAX_FONT_SOURCE_LENGTH } from "@/document/types.ts";
import { fontFamilyNameIssue, fontFamilyUsage, fontTextStyleUsage, fontVariableUsage } from "@/document/fonts.ts";

/**
 * ttf・otf のフォントファイル（バイト列か data URI）を文書に埋め込む。ファミリ名・太さ・斜体はファイルから読む。
 * 同じファミリ・斜体・太さのフォントがすでにあればエラーにする。ただし、文字を絞ったフォントを元に戻せるよう、入っている文字が増えるなら置き換える。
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
  const font: EmbeddedFont = { id: newItemId("ft_", fonts), family, style, weight, source };
  if (!duplicate) return Result.succeed({ document: { ...document, fonts: [...fonts, font] }, font });
  if (!addsCharacters(font, duplicate)) return Result.fail(new Error(`同じフォントがすでに埋め込まれています: ${family}（${duplicate.id}）`));
  return Result.succeed({ document: { ...document, fonts: replaceFont(fonts, duplicate.id, font) }, font });
}

const replaceFont = (fonts: readonly EmbeddedFont[], id: string, next: EmbeddedFont) => fonts.map((font) => font.id === id ? next : font);

/** `next` に、`current` の文字がすべてあり、ほかの文字もあるか。 */
function addsCharacters(next: EmbeddedFont, current: EmbeddedFont): boolean {
  const added = fontCharacters(next);
  const existing = fontCharacters(current);
  return added !== null && existing !== null && added.size > existing.size && [...existing].every((character) => added.has(character));
}

/**
 * 埋め込んだフォントの文字を、文書で使っている文字とよく使う文字に絞り、容量を減らす。
 * 読み込み済みのフォントは ID で見分けるので、絞ったフォントには新しい ID を付ける。
 */
export function subsetFont(document: Document, id: string, subset: FontSubsetter): Result.Result<{ document: Document; font: EmbeddedFont }, Error> {
  const fonts = document.fonts ?? [];
  const font = fonts.find((item) => item.id === id);
  if (!font) return Result.fail(new Error(`フォントが見つかりません: ${id}`));
  const bytes = decodeFontSource(font.source);
  const issue = bytes ? subsetIssue(bytes) : "フォントデータを読み取れません";
  if (!bytes || issue) return Result.fail(new Error(`${font.family}: ${issue}`));
  const kept = keptCharacters(document);
  const reduced = subset(bytes, kept);
  if (Result.isFailure(reduced)) return reduced;
  const info = readFontFile(reduced.value);
  if (Result.isFailure(info)) return info;
  const remaining = readCharacters(reduced.value);
  if ([...fontCharacters(font) ?? []].some((character) => kept.has(character) && !remaining?.has(character))) return Result.fail(new Error(`${font.family}: 必要な文字が失われるため、文字を絞れません`));
  if (reduced.value.length >= bytes.length) return Result.fail(new Error(`${font.family} は、これ以上小さくできません`));
  const next: EmbeddedFont = { ...font, id: newItemId("ft_", fonts), source: encodeFontSource(reduced.value, info.value.format) };
  return Result.succeed({ document: { ...document, fonts: replaceFont(fonts, id, next) }, font: next });
}

/** 埋め込んだフォントを外す。ファミリの最後のファイルで、そのファミリを使うテキスト・フォントの変数・文字スタイルがあるときはエラーにする（黙って書体を変えない）。 */
export function removeFont(document: Document, id: string): Result.Result<Document, Error> {
  const fonts = document.fonts ?? [];
  const font = fonts.find((item) => item.id === id);
  if (!font) return Result.fail(new Error(`フォントが見つかりません: ${id}`));
  const remaining = fonts.filter((item) => item.id !== id);
  if (!remaining.some((item) => item.family === font.family)) {
    const variables = fontVariableUsage(document, font.family);
    const styles = fontTextStyleUsage(document, font.family);
    const texts = fontFamilyUsage(document, font.family) - variables - styles;
    const users = [...(texts > 0 ? [`${texts} 個のテキスト`] : []), ...(variables > 0 ? [`${variables} 個のフォントの変数`] : []), ...(styles > 0 ? [`${styles} 個の文字スタイル`] : [])];
    if (users.length > 0) return Result.fail(new Error(`${font.family} は ${users.join("と ")}で使われているため外せません。先に書体を変えてください`));
  }
  const { fonts: _fonts, ...rest } = document;
  return Result.succeed(remaining.length > 0 ? { ...rest, fonts: remaining } : rest);
}
