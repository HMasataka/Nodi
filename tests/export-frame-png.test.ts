import assert from "node:assert/strict";
import { test } from "vitest";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";

import { Client } from "@modelcontextprotocol/client";
import { Result } from "@praha/byethrow";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

import { agentEditor } from "./support/agentEditor.ts";
import { documentSession } from "./support/documentSession.ts";
import { fakeCanvas } from "./support/fakeCanvas.ts";
import { isDirty } from "../src/document/history.ts";
import { MAX_CAPTURE_EDGE } from "../src/agent/contracts.ts";
import { renderFrameImage } from "../src/export/framePng.ts";
import { toolText } from "./support/toolText.ts";
import { dispatchExportRequest, dispatchSessionRequest } from "../src/agent/sessionBridge.ts";
import { document, failure, frame, rectangle, success } from "./support/factories.ts";
import { instanceInfo, startInstanceServer } from "./support/instanceServer.ts";

function environment(url = "data:image/png;base64,cG5n") {
  const { canvas, environment: base } = fakeCanvas();
  Object.assign(canvas, { toDataURL: () => url });
  return base;
}
const design = document(frame({ id: "small", width: 300, height: 200 }), frame({ id: "tall", width: 784, height: 3136 }), rectangle({ id: "box" }));

test("上限までのフレームは等倍で描き、超えるフレームは長辺を上限に収める", async () => {
  assert.deepEqual(success(await renderFrameImage(design, "small", MAX_CAPTURE_EDGE, environment())),
    { image: { mimeType: "image/png", data: "cG5n" }, width: 300, height: 200, scale: 1 });
  assert.partialDeepStrictEqual(success(await renderFrameImage(design, "tall", MAX_CAPTURE_EDGE, environment())), { width: 392, height: MAX_CAPTURE_EDGE, scale: 0.5 });
  assert.match(failure(await renderFrameImage(design, "box", MAX_CAPTURE_EDGE, environment())).message, /フレームではありません: box/);
  assert.match(failure(await renderFrameImage(design, "small", MAX_CAPTURE_EDGE, environment("data:,"))).message, /PNG を生成できません/);
});

test("MCP の export_frame_png は画像と照合用の数値を返し、文書と履歴を変えない", { timeout: 20000 }, async () => {
  const session = documentSession();
  const editor = agentEditor(design);
  const before = editor.history;
  let afterRender = () => {};
  const directory = await mkdtemp(join(tmpdir(), "nodi-export-"));
  const server = await startInstanceServer(directory, (payload) => {
    if (payload.method === "get_instance_info") return instanceInfo(session.info(), payload.instanceId);
    return payload.method === "export_frame_png"
      ? dispatchExportRequest(() => session.info(), payload, async ({ frameId }) => {
        const image = await renderFrameImage(editor.document, frameId, MAX_CAPTURE_EDGE, environment());
        afterRender();
        return Result.isFailure(image) ? image : Result.succeed({ ...image.value, frameId, revisionId: editor.history.presentRevisionId });
      })
      : dispatchSessionRequest(editor.api, session.info(), payload);
  });
  const client = new Client({ name: "nodi-test", version: "0.1.0" });
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [resolve("scripts/mcp-server.ts")],
      env: { ...process.env, NODI_INSTANCES_DIR: directory }, stderr: "pipe" }));
    await client.callTool({ name: "select_instance", arguments: { instanceId: server.instanceId, documentSessionId: session.info().documentSessionId } });
    const run = (args: Record<string, unknown>) => client.callTool({ name: "export_frame_png", arguments: args });

    const exported = await run({ frameId: "tall" });
    const [image, details] = exported.content as [unknown, { text: string }];
    assert.deepEqual(image, { type: "image", data: "cG5n", mimeType: "image/png" });
    assert.deepEqual(JSON.parse(details.text), { frameId: "tall", revisionId: before.presentRevisionId, width: 392, height: MAX_CAPTURE_EDGE, scale: 0.5 });
    assert.equal(editor.history, before);
    assert.equal(isDirty(editor.history, editor.document), false);

    for (const [args, message] of [[{ frameId: "missing" }, /要素が見つかりません: missing/], [{ frameId: "box" }, /フレームではありません: box/], [{}, /frameId/]] as const) {
      const refused = await run(args);
      assert.equal(refused.isError, true);
      assert.match(toolText(refused), message);
    }

    // 描いているあいだに文書が切り替わったら、描いた画像を返さない。
    afterRender = () => session.replace("/designs/other.nodi");
    assert.match(toolText(await run({ frameId: "small" })), /文書が切り替わりました/);
  } finally {
    await client.close();
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
