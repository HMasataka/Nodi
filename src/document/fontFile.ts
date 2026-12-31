import { Result } from "@praha/byethrow";

import type { FontStyle } from "@/document/types.ts";

/** フォントファイルから読み取った、埋め込みに使う情報。 */
export interface FontFileInfo {
  family: string;
  style: FontStyle;
  weight: [number, number];
  /** `data:font/ttf;base64,…` か `data:font/otf;base64,…`。 */
  format: "ttf" | "otf";
}

const SFNT_TRUETYPE = 0x00010000;
const SFNT_TRUE = 0x74727565; // "true"（古い Mac の TrueType）
const SFNT_OPENTYPE_CFF = 0x4f54544f; // "OTTO"
const WOFF = 0x774f4646; // "wOFF"
const WOFF2 = 0x774f4632; // "wOF2"
const COLLECTION = 0x74746366; // "ttcf"

interface Table { offset: number; length: number }

// 中を読むテーブルの、読み取る項目までの長さ。どのフォントもこれより長いので、短ければ壊れている。
const MINIMUM_TABLE_LENGTHS = new Map([["cmap", 4], ["name", 6], ["OS/2", 64], ["head", 46], ["fvar", 12]]);

function tag(view: DataView, offset: number): string {
  return String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
}

/** フォントファイルの中の表の位置。壊れていれば null。 */
export function fontTables(view: DataView): Map<string, Table> | null {
  if (view.byteLength < 12) return null;
  const count = view.getUint16(4);
  if (view.byteLength < 12 + count * 16) return null;
  const tables = new Map<string, Table>();
  for (let index = 0; index < count; index += 1) {
    const record = 12 + index * 16;
    const offset = view.getUint32(record + 8);
    const length = view.getUint32(record + 12);
    if (offset + length > view.byteLength) return null;
    const name = tag(view, record);
    if (length < (MINIMUM_TABLE_LENGTHS.get(name) ?? 0)) return null;
    tables.set(name, { offset, length });
  }
  return tables;
}

function decodeUtf16(view: DataView, offset: number, length: number): string {
  let text = "";
  for (let index = 0; index + 1 < length; index += 2) text += String.fromCharCode(view.getUint16(offset + index));
  return text;
}

function decodeLatin(view: DataView, offset: number, length: number): string {
  let text = "";
  for (let index = 0; index < length; index += 1) text += String.fromCharCode(view.getUint8(offset + index));
  return text;
}

// name テーブルから、指定した ID の名前を英語（Windows の Unicode、なければ Mac の Roman）で探す。
function readName(view: DataView, table: Table, nameId: number): string | undefined {
  const count = view.getUint16(table.offset + 2);
  const storage = table.offset + view.getUint16(table.offset + 4);
  let fallback: string | undefined;
  for (let index = 0; index < count; index += 1) {
    const record = table.offset + 6 + index * 12;
    if (record + 12 > table.offset + table.length) break;
    const platform = view.getUint16(record);
    const encoding = view.getUint16(record + 2);
    const language = view.getUint16(record + 4);
    const id = view.getUint16(record + 6);
    const length = view.getUint16(record + 8);
    const offset = storage + view.getUint16(record + 10);
    if (id !== nameId || offset + length > view.byteLength) continue;
    if (platform === 3 && (encoding === 1 || encoding === 10)) {
      const text = decodeUtf16(view, offset, length);
      if (language === 0x0409) return text;
      fallback ??= text;
    } else if (platform === 0) {
      fallback ??= decodeUtf16(view, offset, length);
    } else if (platform === 1 && encoding === 0 && language === 0) {
      fallback ??= decodeLatin(view, offset, length);
    }
  }
  return fallback;
}

// 可変フォントの fvar テーブルから、太さの軸（wght）の範囲を読む。
function readWeightAxis(view: DataView, table: Table): [number, number] | undefined {
  const axesOffset = table.offset + view.getUint16(table.offset + 4);
  const axisCount = view.getUint16(table.offset + 8);
  const axisSize = view.getUint16(table.offset + 10);
  for (let index = 0; index < axisCount; index += 1) {
    const axis = axesOffset + index * axisSize;
    if (axis + 20 > table.offset + table.length) return undefined;
    if (tag(view, axis) !== "wght") continue;
    const min = view.getInt32(axis + 4) / 65536;
    const max = view.getInt32(axis + 12) / 65536;
    return [Math.round(min), Math.round(max)];
  }
  return undefined;
}

/** ttf・otf の中身からファミリ名・太さ・斜体を読む。woff・woff2・フォントコレクションは扱わない。 */
export function readFontFile(bytes: Uint8Array): Result.Result<FontFileInfo, Error> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 12) return Result.fail(new Error("フォントファイルが短すぎます"));
  const signature = view.getUint32(0);
  if (signature === WOFF || signature === WOFF2) return Result.fail(new Error("woff・woff2 は取り込めません。ttf か otf を指定してください"));
  if (signature === COLLECTION) return Result.fail(new Error("フォントコレクション（ttc）は取り込めません。ttf か otf を指定してください"));
  if (signature !== SFNT_TRUETYPE && signature !== SFNT_TRUE && signature !== SFNT_OPENTYPE_CFF) return Result.fail(new Error("ttf・otf のフォントファイルではありません"));
  const tables = fontTables(view);
  if (!tables) return Result.fail(new Error("フォントファイルが壊れています"));
  const name = tables.get("name");
  if (!name || !tables.has("cmap")) return Result.fail(new Error("フォントファイルに必要な情報（name・cmap）がありません"));
  // 16 は太さ・斜体を除いたファミリ名（例：Inter SemiBold の Inter）。なければ 1 を使う。
  const family = (readName(view, name, 16) ?? readName(view, name, 1))?.trim();
  if (!family) return Result.fail(new Error("フォントファイルからファミリ名を読み取れません"));

  const os2 = tables.get("OS/2");
  const head = tables.get("head");
  const fvar = tables.get("fvar");
  const staticWeight = os2 ? view.getUint16(os2.offset + 4) : 400;
  const weight = (fvar && readWeightAxis(view, fvar)) ?? [staticWeight, staticWeight];
  const italicBySelection = os2 ? (view.getUint16(os2.offset + 62) & 0x1) !== 0 : false;
  const italicByHead = head ? (view.getUint16(head.offset + 44) & 0x2) !== 0 : false;
  return Result.succeed({
    family,
    style: italicBySelection || italicByHead ? "italic" : "normal",
    weight: [Math.min(Math.max(weight[0], 1), 1000), Math.min(Math.max(weight[1], 1), 1000)],
    format: signature === SFNT_OPENTYPE_CFF ? "otf" : "ttf",
  });
}

/** base64 の data URI をバイト列に戻す。形式が違えば undefined。 */
export function decodeFontSource(source: string): Uint8Array | undefined {
  const comma = source.indexOf(",");
  if (comma < 0 || !source.slice(0, comma).endsWith(";base64")) return undefined;
  let binary: string;
  try {
    binary = atob(source.slice(comma + 1));
  } catch {
    return undefined;
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** バイト列を、埋め込み用の data URI にする。 */
export function encodeFontSource(bytes: Uint8Array, format: FontFileInfo["format"]): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  return `data:font/${format};base64,${btoa(binary)}`;
}
