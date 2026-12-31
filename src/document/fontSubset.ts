import { documentNodes } from "@/document/documentNodes.ts";
import { errorMessage } from "@/document/errors.ts";
import { fontTables } from "@/document/fontFile.ts";
import { JOYO_KANJI } from "@/document/joyoKanji.ts";
import { readCharacters } from "@/document/fontCharacters.ts";
import { Result } from "@praha/byethrow";
import type { Document, TextMark } from "@/document/types.ts";
import { documentOverrides, valueAt } from "@/document/overrides.ts";

/** フォントを、指定した文字（コードポイント）の字形だけにする関数。 */
export type FontSubsetter = (bytes: Uint8Array, characters: ReadonlySet<number>) => Result.Result<Uint8Array, Error>;

// 使っていなくても残す、英数字・かな・記号の範囲。常用漢字は別に足す。
const KEPT_RANGES = [
  [0x20, 0x7e], [0xa0, 0xff], [0x2010, 0x205e], [0x20a0, 0x20c0], [0x2100, 0x22ff], [0x2460, 0x27bf],
  [0x3000, 0x30ff], [0x31f0, 0x33ff], [0xfe30, 0xfe4f], [0xff00, 0xffef],
] as const;

/** 絞り込んだフォントに残す文字。文書の本文にあるすべての文字（どの書体のものも含む）と、よく使う文字。 */
export function keptCharacters(document: Document): Set<number> {
  const characters = new Set<number>();
  for (const [start, end] of KEPT_RANGES) for (let code = start; code <= end; code += 1) characters.add(code);
  const rubies = (marks: unknown) => Array.isArray(marks) ? marks.map((mark: TextMark) => mark.ruby) : [];
  const contents = [...documentNodes(document).flatMap((node) => node.type === "text" ? [node.content, ...rubies(node.marks)] : []),
    ...documentOverrides(document).flatMap(({ override }) => [valueAt(override, "content"), ...rubies(override.marks)])].filter((content) => typeof content === "string");
  for (const text of [JOYO_KANJI, ...contents]) for (const character of text) characters.add(character.codePointAt(0)!);
  return characters;
}

const NO_SUBSETTING = 0x0100;

/** 絞り込めないフォントなら、その理由を返す。 */
export function subsetIssue(bytes: Uint8Array): string | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = fontTables(view);
  if (!tables) return "フォントファイルが壊れています";
  const os2 = tables.get("OS/2");
  if (os2 && (view.getUint16(os2.offset + 8) & NO_SUBSETTING) !== 0) return "このフォントは、文字を絞ることを許可していません";
  // 古い形式の字間と字形の表は、絞り込みで失われて見た目が変わる。
  if ((tables.has("kern") || tables.has("kerx")) && !tables.has("GPOS")) return "字間の情報が古い形式のため、文字を絞れません";
  if ((tables.has("mort") || tables.has("morx")) && !tables.has("GSUB")) return "字形の情報が古い形式のため、文字を絞れません";
  return readCharacters(bytes) ? null : "フォントに入っている文字を調べられません";
}

// harfbuzz の hb-subset.h の値。
const WRITABLE_MEMORY = 2;
const NAME_IDS = 4;
const NAME_LANGUAGES = 5;
const LAYOUT_FEATURES = 6;
const KEEP_MISSING_GLYPH_OUTLINE = 0x40;

type HarfBuzz = Record<string, (...values: number[]) => number> & { memory: WebAssembly.Memory };

/** harfbuzz の WebAssembly を起こして、1回分の絞り込みを用意する。使ったメモリは縮まないので、使い回さず毎回起こす。 */
export async function createFontSubsetter(wasm: BufferSource): Promise<FontSubsetter> {
  const { instance } = await WebAssembly.instantiate(wasm);
  const harfbuzz = instance.exports as unknown as HarfBuzz;
  harfbuzz._initialize();
  return (bytes, characters) => {
    try {
      const data = harfbuzz.malloc(bytes.length);
      const input = harfbuzz.hb_subset_input_create_or_fail();
      if (data === 0 || input === 0) return Result.fail(new Error("フォントの文字を絞れません（メモリが足りません）"));
      new Uint8Array(harfbuzz.memory.buffer).set(bytes, data);
      const face = harfbuzz.hb_face_create(harfbuzz.hb_blob_create(data, bytes.length, WRITABLE_MEMORY, 0, 0), 0);
      // 名前と、文字詰めなどの機能はすべて残す。
      for (const kind of [NAME_IDS, NAME_LANGUAGES, LAYOUT_FEATURES]) {
        const values = harfbuzz.hb_subset_input_set(input, kind);
        harfbuzz.hb_set_clear(values);
        harfbuzz.hb_set_invert(values);
      }
      harfbuzz.hb_subset_input_set_flags(input, harfbuzz.hb_subset_input_get_flags(input) | KEEP_MISSING_GLYPH_OUTLINE);
      const kept = harfbuzz.hb_subset_input_unicode_set(input);
      for (const character of characters) harfbuzz.hb_set_add(kept, character);
      const subset = harfbuzz.hb_subset_or_fail(face, input);
      if (subset === 0) return Result.fail(new Error("フォントの文字を絞れません"));
      const result = harfbuzz.hb_face_reference_blob(subset);
      const start = harfbuzz.hb_blob_get_data(result, 0);
      return Result.succeed(new Uint8Array(harfbuzz.memory.buffer).slice(start, start + harfbuzz.hb_blob_get_length(result)));
    } catch (error) {
      return Result.fail(new Error(`フォントの文字を絞れません: ${errorMessage(error)}`));
    }
  };
}
