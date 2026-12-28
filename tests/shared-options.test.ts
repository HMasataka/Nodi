import { z } from "zod";
import { expect, test } from "vitest";

import { agentInputs } from "../src/agent/contracts.ts";
import { document, frame, icon, image, path, rectangle, success, text } from "./support/factories.ts";
import { type DocumentNode, ICON_LIBRARIES, IMAGE_FITS, LAYOUT_ALIGNMENTS, LAYOUT_JUSTIFIES, LAYOUT_MODES, PATH_FILL_RULES, SHADOW_KINDS, SIZE_MODES, STROKE_CAPS, STROKE_JOINS, TEXT_ALIGNS } from "../src/document/types.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

/** MCP の入力の、`path` の場所で選べる値の一覧。 */
function mcpOptions(tool: keyof typeof agentInputs, ...path: string[]): unknown {
  let schema = z.toJSONSchema(agentInputs[tool]) as Record<string, unknown>;
  for (const key of path) {
    schema = (key === "[]" ? schema.items : (schema.properties as Record<string, unknown>)[key]) as Record<string, unknown>;
    schema = ((schema.anyOf as Record<string, unknown>[] | undefined)?.[0] ?? schema);
  }
  return schema.enum;
}

const stroke = { color: "#000000", width: 1 };

test.each<[string, readonly string[], (value: never) => DocumentNode, unknown]>([
  ["並べ方", LAYOUT_MODES, (layoutMode) => frame({ layoutMode }), mcpOptions("set_frame_layout", "layoutMode")],
  ["交差軸の整列", LAYOUT_ALIGNMENTS, (alignItems) => frame({ alignItems }), mcpOptions("set_frame_layout", "alignItems")],
  ["主軸の分配", LAYOUT_JUSTIFIES, (justifyContent) => frame({ justifyContent }), mcpOptions("set_frame_layout", "justifyContent")],
  ["サイズモード", SIZE_MODES, (mode) => rectangle({ widthConstraint: { mode } }), mcpOptions("set_size_constraint", "mode")],
  ["影の種類", SHADOW_KINDS, (kind) => rectangle({ shadows: [{ kind, color: "#000000", offsetX: 0, offsetY: 0, blur: 0, spread: 0 }] }), mcpOptions("set_shadows", "shadows", "[]", "kind")],
  ["線の端", STROKE_CAPS, (cap) => path({ style: { stroke: { ...stroke, cap } } }), mcpOptions("set_shape_style", "stroke", "cap")],
  ["線の角", STROKE_JOINS, (join) => path({ style: { stroke: { ...stroke, join } } }), mcpOptions("set_shape_style", "stroke", "join")],
  ["塗り規則", PATH_FILL_RULES, (fillRule) => path({ fillRule }), mcpOptions("set_path", "fillRule")],
  ["画像のフィット", IMAGE_FITS, (fit) => image({ style: { fit } }), mcpOptions("set_image_style", "fit")],
  ["文字揃え", TEXT_ALIGNS, (textAlign) => text({ style: { textAlign } }), mcpOptions("set_text_style", "textAlign")],
  ["アイコン集", ICON_LIBRARIES, (library) => icon({ library }), mcpOptions("search_icons", "library")],
])("%sの選択肢は、どれも MCP で指定でき、保存して読み込める", (_name, options, node, accepted) => {
  expect(accepted).toEqual(options);
  for (const option of options) {
    success(parseDocument(success(serializeDocument(document(node(option as never))))));
  }
});
