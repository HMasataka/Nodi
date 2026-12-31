import { errorMessage } from "@/document/errors.ts";
import { Result } from "@praha/byethrow";
import subsetWasmUrl from "harfbuzzjs/dist/harfbuzz-subset.wasm?url";
import { createFontSubsetter, type FontSubsetter } from "@/document/fontSubset.ts";

/** 絞り込みの部品は大きいので、使うときに読み込む。 */
export async function loadFontSubsetter(): Promise<Result.Result<FontSubsetter, Error>> {
  try {
    const response = await fetch(subsetWasmUrl);
    if (!response.ok) return Result.fail(new Error("フォントの文字を絞る部品を読み込めません"));
    return Result.succeed(await createFontSubsetter(await response.arrayBuffer()));
  } catch (error) {
    return Result.fail(new Error(`フォントの文字を絞る部品を読み込めません: ${errorMessage(error)}`));
  }
}
