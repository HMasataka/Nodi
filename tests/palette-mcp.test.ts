import assert from "node:assert/strict";
import { test } from "vitest";

import { createDocument } from "../src/document/commands/index.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import type { PaletteColor } from "../src/document/types.ts";
import { undo } from "../src/document/history.ts";
import { agentEditor, responseData, styleOf } from "./support/agentEditor.ts";
import { document, paletteColor, rectangle, success } from "./support/factories.ts";

test("MCP からパレットを作成・一覧・改名・色変更・削除でき、Undo で戻せる", () => {
  const editor = agentEditor(createDocument());
  const { api } = editor;

  const added = responseData<PaletteColor>(dispatchAgentRequest(api, "add_palette_color", { name: "主色", color: "#123456" }));
  assert.match(added.id, /^pc_/);
  assert.equal(added.name, "主色");
  const colorId = added.id;

  assert.deepEqual(responseData<PaletteColor[]>(dispatchAgentRequest(api, "list_palette", {})), [added]);

  const renamed = responseData<PaletteColor>(dispatchAgentRequest(api, "rename_palette_color", { id: colorId, name: "文字色" }));
  assert.equal(renamed.name, "文字色");

  const recolored = responseData<PaletteColor>(dispatchAgentRequest(api, "set_palette_color", { id: colorId, color: "#ffffff" }));
  assert.equal(recolored.color, "#ffffff");

  const duplicated = responseData<PaletteColor>(dispatchAgentRequest(api, "duplicate_palette_color", { id: colorId }));
  assert.notEqual(duplicated.id, colorId);

  const removed = responseData<{ deleted: boolean }>(dispatchAgentRequest(api, "remove_palette_color", { id: colorId }));
  assert.equal(removed.deleted, true);
  assert.equal(responseData<PaletteColor[]>(dispatchAgentRequest(api, "list_palette", {})).length, 1);

  assert.equal(dispatchAgentRequest(api, "rename_palette_color", { id: colorId, name: "なし" }).ok, false);
  const before = editor.document;
  editor.history = undo(editor.history);
  assert.notEqual(editor.document, before);
});

test("MCP のスタイル変更は直接 HEX とパレット参照の両方を受け付け、get_element はパレットを返す", () => {
  const palette = [paletteColor({ id: "pc1", name: "主色", color: "#123456" })];
  const editor = agentEditor({ ...document(rectangle()), palette });
  const { api } = editor;

  assert.equal(dispatchAgentRequest(api, "set_shape_style", { id: "rectangle", fill: "#abcdef" }).ok, true);
  assert.equal(styleOf(success(api.getElement("rectangle")), "rectangle").fill, "#abcdef");

  const ref = { type: "palette" as const, id: "pc1" };
  assert.equal(dispatchAgentRequest(api, "set_shape_style", { id: "rectangle", fill: ref }).ok, true);
  assert.deepEqual(styleOf(success(api.getElement("rectangle")), "rectangle").fill, ref);
  assert.deepEqual(success(api.getElement("rectangle")).palette, palette);

  assert.equal(dispatchAgentRequest(api, "set_text_style", { id: "rectangle", color: ref }).ok, false);
});
