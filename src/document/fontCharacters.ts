import { decodeFontSource, fontTables } from "@/document/fontFile.ts";
import type { EmbeddedFont, TextMark, TextNode } from "@/document/types.ts";

// 埋め込んだフォントは書き換えないので、フォントごとに一度だけ読む。
const cache = new WeakMap<EmbeddedFont, ReadonlySet<number> | null>();

/** フォントに字形がある文字（コードポイント）。読み取れない形式なら null。 */
export function fontCharacters(font: EmbeddedFont): ReadonlySet<number> | null {
  const known = cache.get(font);
  if (known !== undefined) return known;
  const bytes = decodeFontSource(font.source);
  const characters = bytes ? readCharacters(bytes) : null;
  cache.set(font, characters);
  return characters;
}

/** cmap テーブルの Unicode の対応表（形式 4 と 12）から、字形のある文字を読む。 */
export function readCharacters(bytes: Uint8Array): ReadonlySet<number> | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const cmap = fontTables(view)?.get("cmap");
  if (!cmap) return null;
  try {
    const characters = new Set<number>();
    let found = false;
    for (let index = 0; index < view.getUint16(cmap.offset + 2); index += 1) {
      const record = cmap.offset + 4 + index * 8;
      const platform = view.getUint16(record);
      const encoding = view.getUint16(record + 2);
      if (platform !== 0 && !(platform === 3 && (encoding === 1 || encoding === 10))) continue;
      const table = cmap.offset + view.getUint32(record + 4);
      const format = view.getUint16(table);
      if (format === 4) readSegments(view, table, characters);
      else if (format === 12) readGroups(view, table, characters);
      else continue;
      found = true;
    }
    return found ? characters : null;
  } catch {
    // 表の長さが足りない壊れたフォントは、文字を調べられないものとして扱う。
    return null;
  }
}

function readSegments(view: DataView, table: number, characters: Set<number>) {
  const size = view.getUint16(table + 6);
  const ends = table + 14;
  const starts = ends + size + 2;
  for (let segment = 0; segment < size; segment += 2) {
    const start = view.getUint16(starts + segment);
    const end = view.getUint16(ends + segment);
    const delta = view.getUint16(starts + size + segment);
    const rangeAt = starts + size * 2 + segment;
    const range = view.getUint16(rangeAt);
    for (let code = start; code <= end && code < 0xffff; code += 1) {
      const glyph = range === 0 ? code : view.getUint16(rangeAt + range + (code - start) * 2);
      if (glyph !== 0 && ((glyph + delta) & 0xffff) !== 0) characters.add(code);
    }
  }
}

function readGroups(view: DataView, table: number, characters: Set<number>) {
  for (let group = 0; group < view.getUint32(table + 12); group += 1) {
    const record = table + 16 + group * 12;
    const start = view.getUint32(record);
    const end = Math.min(view.getUint32(record + 4), 0x10ffff);
    const glyph = view.getUint32(record + 8);
    for (let code = start; code <= end; code += 1) if (glyph + code - start !== 0) characters.add(code);
  }
}

/** ファミリのうち、その太さの文字を描くファイル。CSS の選び方に合わせる。 */
function matchingFont(fonts: readonly EmbeddedFont[], family: string, weight: number): EmbeddedFont | undefined {
  const files = fonts.filter((font) => font.family === family);
  const upright = files.filter((font) => font.style === "normal");
  // 外れた太さは近い順に選ぶ。400〜500 は 500 まで、細い側、太い側の順、ほかは細い字なら細い側、太い字なら太い側を先にする。
  const rank = ({ weight: [min, max] }: EmbeddedFont) => {
    if (min <= weight && weight <= max) return 0;
    const heavier = min > weight;
    const distance = heavier ? min - weight : weight - max;
    if (weight >= 400 && weight <= 500 && heavier && min <= 500) return distance;
    return distance + (heavier === weight > 500 ? 1000 : 2000);
  };
  return [...(upright.length > 0 ? upright : files)].sort((first, second) => rank(first) - rank(second))[0];
}

// 字形を持たないのが普通の文字（空白、改行、文字のつなぎ方や異体字を指定する文字）。
const INVISIBLE = /[\s\p{Cc}\p{Cf}\p{Variation_Selector}]/u;

/** テキストの文字のうち、埋め込んだフォントに字形がなく、組み込みの既定の書体で描かれる文字。重複は除く。 */
export function missingCharacters(node: TextNode, fonts: readonly EmbeddedFont[] | undefined): string {
  if (!fonts || fonts.length === 0) return "";
  const embedded = fonts;
  const missing = new Set<string>();
  let offset = 0;
  function check(character: string, mark: TextMark | undefined) {
    if (INVISIBLE.test(character)) return;
    const family = mark?.fontFamily ?? (mark?.code ? "monospace" : node.style.fontFamily);
    const font = matchingFont(embedded, family, mark?.fontWeight ?? node.style.fontWeight);
    const characters = font && fontCharacters(font);
    if (characters && !characters.has(character.codePointAt(0)!)) missing.add(character);
  }
  for (const character of node.content) {
    const position = offset;
    offset += character.length;
    check(character, node.marks?.find((item) => item.start <= position && position < item.end));
  }
  for (const mark of node.marks ?? []) for (const character of mark.ruby ?? "") check(character, mark);
  return [...missing].join("");
}
