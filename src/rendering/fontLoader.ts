import { Result } from "@praha/byethrow";

import { decodeFontSource } from "@/document/fontFile.ts";
import type { EmbeddedFont } from "@/document/types.ts";
import { embeddedFontCssName } from "@/document/fonts.ts";
import { errorMessage } from "@/document/errors.ts";

// 登録済みのフォント。ID ごとに1つ。データは変わらないので、同じ ID は読み直さない。
const registered = new Map<string, Promise<Result.Result<FontFace, Error>>>();

function register(font: EmbeddedFont, fonts: FontFaceSet): Promise<Result.Result<FontFace, Error>> {
  const bytes = decodeFontSource(font.source);
  if (!bytes) return Promise.resolve(Result.fail(new Error(`フォントを読み込めません: ${font.family}`)));
  const weight = font.weight[0] === font.weight[1] ? String(font.weight[0]) : `${font.weight[0]} ${font.weight[1]}`;
  const face = new FontFace(embeddedFontCssName(font.family), bytes.slice().buffer, { weight, style: font.style });
  return face.load().then(
    (loaded) => { fonts.add(loaded); return Result.succeed(loaded); },
    (error: unknown) => Result.fail(new Error(`フォントを読み込めません: ${font.family}（${errorMessage(error)}）`)),
  );
}

/**
 * 文書に埋め込んだフォントを、編集画面（DOM）と PNG（Canvas）が共用する `document.fonts` に登録し、読み込み終わるまで待つ。
 * 文書から外れたフォントは登録を解く。FontFace がない環境（テストなど）では何もしない。
 */
export async function loadEmbeddedFonts(fonts: readonly EmbeddedFont[] | undefined): Promise<Result.Result<void, Error>> {
  if (typeof FontFace === "undefined" || typeof document === "undefined") return Result.succeed();
  const set = document.fonts;
  const ids = new Set((fonts ?? []).map((font) => font.id));
  for (const [id, pending] of registered) {
    if (ids.has(id)) continue;
    registered.delete(id);
    void pending.then((result) => { if (Result.isSuccess(result)) set.delete(result.value); });
  }
  const results = await Promise.all((fonts ?? []).map((font) => {
    const existing = registered.get(font.id);
    if (existing) return existing;
    const pending = register(font, set);
    registered.set(font.id, pending);
    return pending;
  }));
  const failure = results.find(Result.isFailure);
  return failure ?? Result.succeed();
}

/** 登録を試みて読み込めなかった埋め込みフォントの ID。`loadEmbeddedFonts` のあとに呼ぶ。 */
export async function failedEmbeddedFontIds(fonts: readonly EmbeddedFont[] | undefined): Promise<string[]> {
  const results = await Promise.all((fonts ?? []).map(async (font) => {
    const pending = registered.get(font.id);
    return pending && Result.isFailure(await pending) ? [font.id] : [];
  }));
  return results.flat();
}
