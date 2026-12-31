// テスト用の最小限の ttf・otf。ファミリ名・太さ・斜体・可変フォントの太さの軸だけを持つ（`characters` を渡さなければ字形はない）。
export interface TestFontOptions {
  family: string;
  /** 16 番（ファミリ名）を使わず 1 番だけにした名前。太さごとのファイルの「Inter SemiBold」など。 */
  legacyFamily?: string;
  weight?: number;
  italic?: boolean;
  weightAxis?: [number, number];
  /** 字形を持たせる文字。どれも同じ三角形で、幅だけ文字ごとに変える。 */
  characters?: string;
  /** 埋め込みの許可（OS/2 の fsType）。 */
  embedding?: number;
  signature?: "ttf" | "otf" | "woff2";
}

const SIGNATURES = { ttf: 0x00010000, otf: 0x4f54544f, woff2: 0x774f4632 };

function table(size: number, fill: (view: DataView) => void): Uint8Array {
  const bytes = new Uint8Array(size);
  fill(new DataView(bytes.buffer));
  return bytes;
}

function nameTable(names: [number, string][]): Uint8Array {
  const strings = names.map(([, text]) => text);
  const storageOffset = 6 + names.length * 12;
  const size = storageOffset + strings.reduce((sum, text) => sum + text.length * 2, 0);
  return table(size, (view) => {
    view.setUint16(2, names.length);
    view.setUint16(4, storageOffset);
    let offset = 0;
    names.forEach(([id, text], index) => {
      const record = 6 + index * 12;
      view.setUint16(record, 3);
      view.setUint16(record + 2, 1);
      view.setUint16(record + 4, 0x0409);
      view.setUint16(record + 6, id);
      view.setUint16(record + 8, text.length * 2);
      view.setUint16(record + 10, offset);
      for (let char = 0; char < text.length; char += 1) view.setUint16(storageOffset + offset + char * 2, text.charCodeAt(char));
      offset += text.length * 2;
    });
  });
}

/** `characters` の字形と、それを引く表。0 番は「字形がない」ことを表す空の字形。 */
function glyphTables(characters: string): [string, Uint8Array][] {
  const codes = [...new Set(characters)].map((character) => character.codePointAt(0)!).sort((first, second) => first - second);
  const count = codes.length + 1;
  const GLYPH_SIZE = 32;
  return [
    ["cmap", table(28 + codes.length * 12, (view) => {
      [[2, 1], [4, 3], [6, 10], [12, 12]].forEach(([offset, value]) => view.setUint16(offset, value));
      view.setUint32(8, 12);
      view.setUint32(16, 16 + codes.length * 12);
      view.setUint32(24, codes.length);
      codes.forEach((code, index) => [code, code, index + 1].forEach((value, item) => view.setUint32(28 + index * 12 + item * 4, value)));
    })],
    ["glyf", table(codes.length * GLYPH_SIZE, (view) => codes.forEach((_, index) => {
      const glyph = index * GLYPH_SIZE;
      [1, 0, 0, 500, 700, 2, 0].forEach((value, item) => view.setInt16(glyph + item * 2, value));
      [1, 1, 1].forEach((flag, item) => view.setUint8(glyph + 14 + item, flag));
      [0, 500, -250, 0, 0, 700].forEach((value, item) => view.setInt16(glyph + 17 + item * 2, value));
    }))],
    ["hhea", table(36, (view) => { [[0, 1], [4, 800], [6, -200], [34, count]].forEach(([offset, value]) => view.setInt16(offset, value)); })],
    ["hmtx", table(count * 4, (view) => { for (let index = 0; index < count; index += 1) view.setUint16(index * 4, 500 + index); })],
    ["loca", table((count + 1) * 4, (view) => { for (let index = 1; index <= count; index += 1) view.setUint32(index * 4, (index - 1) * GLYPH_SIZE); })],
    ["maxp", table(32, (view) => { view.setUint32(0, 0x00010000); view.setUint16(4, count); view.setUint16(6, 3); view.setUint16(8, 1); })],
  ];
}

export function testFontBytes(options: TestFontOptions): Uint8Array {
  const tables: [string, Uint8Array][] = [
    ...(options.characters ? glyphTables(options.characters) : [["cmap", new Uint8Array(4)] as [string, Uint8Array]]),
    ["head", table(54, (view) => { view.setUint16(0, 1); view.setUint32(12, 0x5f0f3cf5); view.setUint16(18, 1000); view.setUint16(44, options.italic ? 0x2 : 0); view.setUint16(50, 1); })],
    ["name", nameTable(options.legacyFamily ? [[1, options.legacyFamily]] : [[1, `${options.family} Regular`], [16, options.family]])],
    ["OS/2", table(78, (view) => { view.setUint16(4, options.weight ?? 400); view.setUint16(8, options.embedding ?? 0); view.setUint16(62, options.italic ? 0x1 : 0x40); })],
  ];
  if (options.weightAxis) {
    tables.push(["fvar", table(36, (view) => {
      view.setUint16(0, 1);
      view.setUint16(4, 16);
      view.setUint16(6, 2);
      view.setUint16(8, 1);
      view.setUint16(10, 20);
      [0x77, 0x67, 0x68, 0x74].forEach((code, index) => view.setUint8(16 + index, code));
      view.setInt32(20, options.weightAxis![0] * 65536);
      view.setInt32(24, 400 * 65536);
      view.setInt32(28, options.weightAxis![1] * 65536);
    })]);
  }
  const headerSize = 12 + tables.length * 16;
  const total = headerSize + tables.reduce((sum, [, bytes]) => sum + bytes.length, 0);
  const result = new Uint8Array(total);
  const view = new DataView(result.buffer);
  view.setUint32(0, SIGNATURES[options.signature ?? "ttf"]);
  view.setUint16(4, tables.length);
  let offset = headerSize;
  tables.forEach(([tag, bytes], index) => {
    const record = 12 + index * 16;
    for (let char = 0; char < 4; char += 1) view.setUint8(record + char, tag.charCodeAt(char));
    view.setUint32(record + 8, offset);
    view.setUint32(record + 12, bytes.length);
    result.set(bytes, offset);
    offset += bytes.length;
  });
  return result;
}

export function testFontSource(options: TestFontOptions): string {
  return `data:font/ttf;base64,${Buffer.from(testFontBytes(options)).toString("base64")}`;
}
