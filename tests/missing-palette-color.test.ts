import assert from "node:assert/strict";
import { test } from "vitest";

import { serializeDocument } from "../src/persistence/format.ts";
import { addNode, type AddNodeInput, setBorder, setFrameStyle, setIcon, setNodeStyle, setShadows, setTextMarkRange, setTextMarks, setTextStyle } from "../src/document/commands/index.ts";
import type { Color, Document } from "../src/document/types.ts";
import { document, ellipse, failure, frame, icon, paletteColor, path, rectangle, success, text } from "./support/factories.ts";

const original = { ...document(frame(), rectangle({ style: { cornerRadii: { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 } } }), ellipse(), path(), text(), icon()), palette: [paletteColor()] };
const gradient = (color: Color) => ({ type: "linear" as const, start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, stops: [{ position: 0, color: "#ffffff" }, { position: 1, color }] });
const updated = (result: ReturnType<typeof addNode>) => result.type === "Failure" ? result : { ...result, value: result.value.document };

const EDITS: Record<string, (color: Color) => ReturnType<typeof setNodeStyle>> = {
  "矩形の塗り": (color) => setNodeStyle(original, "rectangle", { fill: color }),
  "楕円のグラデーション": (color) => setNodeStyle(original, "ellipse", { fill: gradient(color) }),
  "パスの線": (color) => setNodeStyle(original, "path", { stroke: { color, width: 1 } }),
  "矩形の辺線": (color) => setBorder(original, "rectangle", { top: { color, width: 1 } }),
  "フレームの塗り": (color) => setFrameStyle(original, "frame", { fill: color }),
  "フレームの辺線": (color) => setBorder(original, "frame", { left: { color, width: 1 } }),
  "影": (color) => setShadows(original, "rectangle", [{ kind: "outer", color, offsetX: 0, offsetY: 1, blur: 2, spread: 0 }]),
  "文字色": (color) => setTextStyle(original, "text", { color }),
  "装飾の文字色": (color) => setTextMarks(original, "text", [{ start: 0, end: 1, color }]),
  "範囲を選んだ装飾の文字色": (color) => setTextMarkRange(original, "text", { content: "テキスト", start: 0, end: 1, patch: { color } }),
  "アイコンの色": (color) => setIcon(original, "icon", { color }),
  "追加するアイコンの色": (color) => updated(addNode(original, { type: "icon", icon: "house", x: 0, y: 0, width: 24, height: 24, color } satisfies AddNodeInput)),
};

test.each(Object.entries(EDITS))("%sに、パレットにない色は指定できず、ある色なら保存できる", (_name, edit) => {
  assert.match(failure(edit({ type: "palette", id: "nope" })).message, /参照先のパレット色が見つかりません: nope/);
  const doc: Document = success(edit({ type: "palette", id: "pc1" }));
  success(serializeDocument(doc));
});
