import assert from "node:assert/strict";
import { test } from "vitest";

import { createDocument } from "../src/document/commands/index.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { agentEditor, styleOf } from "./support/agentEditor.ts";
import { defined, nodeOf, success } from "./support/factories.ts";
import { isDirty, undo } from "../src/document/history.ts";

test("AI API の変更は同じ履歴に入り、名前と ID を階層付きで返す", () => {
  let selectedId: string | null = null;
  const editor = agentEditor(createDocument(), { getSelectedId: () => selectedId });
  const { api } = editor;
  const frame = success(api.add({ type: "frame", name: "画面", x: 0, y: 0, width: 400, height: 300 }));
  const first = success(api.add({ type: "rectangle", parentId: frame.id, name: "ボタン", x: 10, y: 20, width: 100, height: 40 }));
  const second = success(api.add({ type: "rectangle", parentId: frame.id, name: "ボタン", x: 30, y: 20, width: 100, height: 40 }));
  selectedId = first.id;
  assert.equal(defined(success(api.getState()).selected).id, first.id);
  assert.equal(first.path, "画面 › ボタン");
  assert.notEqual(first.id, second.id);
  assert.equal(success(api.move(second.id, 70, 80)).x, 70);
  assert.equal(success(api.rename(first.id, "送信")).path, "画面 › 送信");
  assert.equal(success(api.getElement(second.id)).name, "ボタン");
  assert.ok(isDirty(editor.history));
  assert.equal(editor.history.past.length, 5);
  editor.history = undo(editor.history);
  assert.equal(success(api.getElement(first.id)).name, "ボタン");
});

test("存在しない ID や無効な入力は失敗し、履歴を変更しない", () => {
  const editor = agentEditor(createDocument());
  const { api } = editor;
  assert.equal(api.getElement("missing").type, "Failure");
  assert.equal(api.rename("missing", "名前").type, "Failure");
  assert.equal(api.move("missing", 0, 0).type, "Failure");
  assert.equal(api.add({ type: "rectangle", name: " ", x: 0, y: 0, width: 20, height: 20 }).type, "Failure");
  assert.equal(editor.history.past.length, 0);
  assert.equal(isDirty(editor.history), false);
});

test("テキストの本文と表示属性を階層付きで参照・編集できる", () => {
  const editor = agentEditor(createDocument());
  const { api } = editor;
  const frame = success(api.add({ type: "frame", name: "画面", x: 0, y: 0, width: 400, height: 300 }));
  const text = success(api.add({ type: "text", parentId: frame.id, name: "見出し", content: "Hello", x: 10, y: 50, width: 200, height: 40 }));
  assert.equal(text.path, "画面 › 見出し");
  assert.equal(text.content, "Hello");
  assert.equal(styleOf(text, "text").fontSize, 16);
  assert.equal(styleOf(text, "text").textAlign, "left");
  assert.equal(styleOf(text, "text").fontFamily, "default");
  assert.equal(styleOf(text, "text").fontWeight, 400);
  assert.equal(styleOf(text, "text").lineHeight, 1.4);
  assert.equal(styleOf(text, "text").letterSpacing, 0);
  assert.equal(styleOf(success(api.setTextStyle(text.id, { fontFamily: "system", fontWeight: 700 })), "text").fontWeight, 700);
  assert.equal(styleOf(success(api.setTextStyle(text.id, { lineHeight: 1.6, letterSpacing: -0.5 })), "text").letterSpacing, -0.5);
  assert.deepEqual(success(api.setTextMarks(text.id, [{ start: 0, end: 5, fontWeight: 700 }])).marks, [{ start: 0, end: 5, fontWeight: 700 }]);
  defined(success(api.getElement(text.id)).marks)[0].start = 2;
  assert.equal(defined(success(api.getElement(text.id)).marks)[0].start, 0);
  assert.equal(success(api.setTextContent(text.id, "Nodi")).content, "Nodi");
  assert.deepEqual(success(api.getElement(text.id)).marks, [{ start: 0, end: 4, fontWeight: 700 }]);
  assert.equal(api.setTextContent(frame.id, "invalid").type, "Failure");
  assert.equal(editor.history.past.length, 6);
  assert.ok(isDirty(editor.history));
});

test("画像の4隅を MCP 経由で変更し、不正入力は履歴に残さない", () => {
  const editor = agentEditor(createDocument());
  const { api } = editor;
  const image = success(api.add({ type: "image", source: "data:image/png;base64,aGVsbG8=", x: 0, y: 0, width: 20, height: 20 }));
  const radii = { topLeft: 1, topRight: 2, bottomRight: 3, bottomLeft: 4 };
  assert.deepEqual(dispatchAgentRequest(api, "set_image_style", { id: image.id, cornerRadii: radii }), {
    ok: true, data: { ...image, style: { ...image.style, cornerRadii: radii } },
  });
  assert.equal(editor.history.past.length, 2);
  for (const cornerRadii of [{ ...radii, bottomLeft: -1 }, { topLeft: 2 }, { ...radii, extra: 2 }]) {
    assert.equal(dispatchAgentRequest(api, "set_image_style", { id: image.id, cornerRadii }).ok, false);
  }
  assert.equal(dispatchAgentRequest(api, "set_image_style", { id: image.id, fill: "#ffffff" }).ok, false);
  assert.equal(editor.history.past.length, 2);
  assert.deepEqual(styleOf(success(api.getElement(image.id)), "image").cornerRadii, radii);
});

test("コンポーネントとインスタンスを MCP 経由で取得・作成・編集できる", () => {
  const editor = agentEditor(createDocument());
  const { api } = editor;
  const frame = success(api.add({ type: "frame", name: "ボタン", x: 0, y: 0, width: 200, height: 100 }));
  success(api.add({ type: "text", parentId: frame.id, name: "ラベル", content: "元", x: 10, y: 10, width: 100, height: 40 }));

  const created = success(api.createComponent(frame.id, "ボタン"));
  const componentId = created.id;
  assert.equal(success(api.listComponents()).components.length, 1);
  assert.equal(success(api.renameComponent(componentId, "主ボタン")).name, "主ボタン");

  const instance = success(api.addInstance({ componentRef: componentId, x: 100, y: 100 }));
  assert.equal(instance.type, "instance");
  assert.equal(instance.componentRef, componentId);

  const textChildId = nodeOf(success(api.listComponents()).components[0].node, "frame").children[0].id;
  const overridden = success(api.setInstanceOverride(instance.id, textChildId, { content: "変更後" }));
  assert.deepEqual(overridden.overrides, { [textChildId]: { content: "変更後" } });
  assert.deepEqual(success(api.resetInstanceOverride(instance.id, textChildId)).overrides, {});

  assert.equal(api.removeComponent(componentId).type, "Failure");
  const detached = success(api.detachInstance(instance.id));
  assert.equal(detached.type, "frame");
  assert.equal(success(api.removeComponent(componentId)).deleted, true);

  assert.equal(dispatchAgentRequest(api, "set_instance_override", { id: instance.id, childId: textChildId }).ok, false);
  assert.equal(dispatchAgentRequest(api, "add_instance", { componentRef: "missing", x: 0, y: 0 }).ok, false);
  assert.ok(isDirty(editor.history));
});
