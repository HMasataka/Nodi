import assert from "node:assert/strict";
import { documentSession } from "./support/documentSession.ts";
import { test } from "vitest";

import type { AgentApi } from "../src/agent/api.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { dispatchCaptureRequest, dispatchFileRequest, dispatchImageRequest } from "../src/agent/sessionBridge.ts";

const session = documentSession();
const request = <Method extends string>(method: Method, args: unknown) => ({ method, args, documentSessionId: session.info().documentSessionId });
const unused = () => assert.fail("入力が不正なら操作を呼ばない");
const api = new Proxy({}, { get: unused }) as AgentApi;
const files = { save: unused, create: unused, open: unused };
const errorOf = (response: { ok: boolean; error?: string }) => { assert.equal(response.ok, false); return response.error ?? ""; };

test("編集の入力が不正なら、不正な項目の名前をすべて示す", () => {
  const error = errorOf(dispatchAgentRequest(api, "move_element", { id: "a", x: "1", y: null }));
  assert.match(error, /^x: .+\ny: .+$/);
});

test("入れ子の項目は、最上位からの位置で示す", () => {
  assert.match(errorOf(dispatchAgentRequest(api, "set_shadows", { id: "a", shadows: [{ offsetX: "1" }] })), /^shadows\.0\.offsetX: /m);
});

test("撮影・画像の追加・ファイル操作の入力が不正なときも、項目の名前を示す", async () => {
  assert.match(errorOf(await dispatchCaptureRequest(session.info, request("capture_canvas", { frameId: 1 }), unused)), /^frameId: /);
  assert.match(errorOf(await dispatchImageRequest(() => api, session.info, request("add_image", { source: 1 }), unused)), /^source: /m);
  assert.match(errorOf(await dispatchFileRequest(session.info, request("save_document", { path: 1 }), files)), /^path: /);
  assert.match(errorOf(await dispatchFileRequest(session.info, request("open_document", {}), files)), /^path: /);
  assert.match(errorOf(await dispatchFileRequest(session.info, request("new_document", { name: "a" }), files)), /name/);
});
