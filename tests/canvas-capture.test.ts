import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { test } from "vitest";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";

import { Client } from "@modelcontextprotocol/client";
import { Result } from "@praha/byethrow";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

import { createAgentApi } from "../src/agent/api.ts";
import { MAX_CAPTURE_EDGE } from "../src/agent/contracts.ts";
import { type CanvasCamera, captureCamera } from "../src/pages/editor/camera.ts";
import { type CanvasCaptureSource, type CanvasView, type CaptureEnvironment, captureLayout, createCanvasCapture } from "../src/pages/editor/canvasCapture.ts";
import { commit, createHistory, isDirty } from "../src/document/history.ts";
import { createDocumentSession, dispatchCaptureRequest, dispatchSessionRequest } from "../src/agent/sessionBridge.ts";
import { document, rectangle } from "./support/factories.ts";

const element = {} as HTMLElement;

// 切り出した大きさが分かる、PNG の代わりの base64。
function fakePng(width: number, height: number) {
  return Buffer.from(`png:${width}x${height}`).toString("base64");
}

function canvasView(overrides: Partial<CanvasView> = {}): CanvasView {
  return { element, viewport: { x: 200, y: 40, width: 800, height: 600 }, camera: { zoom: 2, scrollLeft: 100, scrollTop: 50 },
    windowWidth: 1200, devicePixelRatio: 2, ...overrides };
}

const VIEW_CAMERA: CanvasCamera = { zoom: 2, scrollLeft: 100, scrollTop: 50 };
const FRAMES: Record<string, { x: number; y: number; width: number; height: number }> = { nd_card: { x: 1000, y: 2000, width: 1600, height: 900 } };

// アプリと同じく、フレームを撮るときは一時的に表示を動かし、restore で元に戻す。
function fakeSource(events: string[] = [], revisionId = () => "rev_1") {
  let camera = VIEW_CAMERA;
  const source: CanvasCaptureSource = {
    view: () => canvasView({ camera }),
    revisionId,
    showFrame(id) {
      const bounds = FRAMES[id];
      if (!bounds) return Result.fail(new Error(id === "nd_text" ? `フレームではありません: ${id}` : `要素が見つかりません: ${id}`));
      const previous = camera;
      camera = captureCamera(bounds, { width: 800, height: 600 });
      events.push("show");
      return Result.succeed({ bounds, restore: () => { camera = previous; events.push("restore-view"); } });
    },
  };
  return { source, camera: () => camera };
}

function fakeEnvironment(options: { snapshot?: () => Promise<ArrayBuffer> } = {}) {
  const events: string[] = [];
  const environment: CaptureEnvironment = {
    snapshot: options.snapshot ?? (async () => { events.push("snapshot"); return new ArrayBuffer(0); }),
    decode: async () => ({ width: 2400, height: 1600, crop: async (layout) => Result.succeed(fakePng(layout.width, layout.height)) }),
    hideChrome: (_element, includeOverlays) => { events.push(includeOverlays ? "hide-chrome" : "hide"); return () => events.push("restore"); },
    settle: async () => { events.push("settle"); },
  };
  return { environment, events };
}

test("キャンバスの表示範囲を WebView の画像から切り出し、写る文書の範囲と倍率を求める", () => {
  // WebView の幅 1200 CSS px を 2400 画素で撮ったので、1 CSS px は 2 画素。
  const layout = captureLayout(canvasView(), { width: 2400, height: 1600 }, undefined, 10_000);
  assert.deepEqual(layout.source, { x: 400, y: 80, width: 1600, height: 1200 });
  assert.deepEqual({ width: layout.width, height: layout.height, downscale: layout.downscale }, { width: 1600, height: 1200, downscale: 1 });
  // 画面の左上は文書の (100 / 2, 50 / 2)、幅 800 CSS px はズーム 2 で文書の 400。
  assert.deepEqual(layout.region, { x: 50, y: 25, width: 400, height: 300 });
});

test("長辺が上限を超えるときは縮小し、縮小の倍率を返す", () => {
  const layout = captureLayout(canvasView(), { width: 2400, height: 1600 });
  assert.equal(layout.width, MAX_CAPTURE_EDGE);
  assert.equal(layout.height, 1176);
  assert.equal(layout.downscale, MAX_CAPTURE_EDGE / 1600);
  assert.deepEqual(layout.region, { x: 50, y: 25, width: 400, height: 300 });
});

test("範囲を指定すると、その範囲のうちキャンバスに見えている部分だけを切り出す", () => {
  // 文書の (100, 100)〜(300, 250) は、ズーム 2・オフセット (100, 50) でキャンバスの (100, 150)〜(500, 450)。
  const inside = captureLayout(canvasView(), { width: 2400, height: 1600 }, { x: 100, y: 100, width: 200, height: 150 }, 10_000);
  assert.deepEqual(inside.source, { x: 600, y: 380, width: 800, height: 600 });
  assert.deepEqual(inside.region, { x: 100, y: 100, width: 200, height: 150 });
  // 左と上がキャンバスの外へはみ出す範囲は、はみ出した分を切り捨てる。
  const clipped = captureLayout(canvasView(), { width: 2400, height: 1600 }, { x: 0, y: 0, width: 100, height: 100 }, 10_000);
  assert.deepEqual(clipped.region, { x: 50, y: 25, width: 50, height: 75 });
});

test("フレームを撮る表示は、フレーム全体が余白なしで収まる倍率にし、等倍を超えて拡大しない", () => {
  assert.deepEqual(captureCamera({ x: 1000, y: 2000, width: 1600, height: 900 }, { width: 800, height: 600 }), { zoom: 0.5, scrollLeft: 500, scrollTop: 925 });
  assert.equal(captureCamera({ x: 0, y: 0, width: 100, height: 50 }, { width: 800, height: 600 }).zoom, 1);
});

test("フレームを指定すると一時的に表示を動かしてフレームの範囲を撮り、撮った後に表示を戻す", async () => {
  const events: string[] = [];
  const { source, camera } = fakeSource(events);
  const { environment, events: environmentEvents } = fakeEnvironment();
  const result = await createCanvasCapture(source, environment)({ frameId: "nd_card" });
  assert.ok(Result.isSuccess(result));
  assert.equal(result.value.frameId, "nd_card");
  assert.equal(result.value.zoom, 0.5);
  assert.deepEqual(result.value.region, FRAMES.nd_card);
  // 1600 × 900 のフレームはズーム 0.5 で 800 × 450 CSS px、画像では 1600 × 900 画素。長辺 1568 に縮める。
  assert.deepEqual({ width: result.value.width, height: result.value.height }, { width: MAX_CAPTURE_EDGE, height: 882 });
  assert.equal(result.value.scale, MAX_CAPTURE_EDGE / 1600);
  assert.deepEqual(events, ["show", "restore-view"]);
  assert.deepEqual(environmentEvents, ["hide", "settle", "snapshot", "restore"]);
  assert.deepEqual(camera(), VIEW_CAMERA);
});

test("フレームの指定が誤っていればエラーにし、撮影に失敗しても表示を戻す", async () => {
  for (const [frameId, message] of [["missing", "要素が見つかりません: missing"], ["nd_text", "フレームではありません: nd_text"]]) {
    const { environment, events } = fakeEnvironment();
    const result = await createCanvasCapture(fakeSource().source, environment)({ frameId });
    assert.ok(Result.isFailure(result));
    assert.equal(result.error.message, message);
    assert.deepEqual(events, []);
  }
  const { source, camera } = fakeSource();
  const { environment } = fakeEnvironment({ snapshot: () => Promise.reject(new Error("撮影に失敗しました")) });
  const failed = await createCanvasCapture(source, environment)({ frameId: "nd_card" });
  assert.ok(Result.isFailure(failed));
  assert.deepEqual(camera(), VIEW_CAMERA);
});

test("撮影は選択枠などを隠して描き終えてから撮り、撮った後に元へ戻す", async () => {
  const { environment, events } = fakeEnvironment();
  const capture = createCanvasCapture(fakeSource().source, environment);
  const result = await capture();
  assert.ok(Result.isSuccess(result));
  assert.deepEqual(events, ["hide", "settle", "snapshot", "restore"]);
  assert.deepEqual(result.value, {
    image: { mimeType: "image/png", data: fakePng(MAX_CAPTURE_EDGE, 1176) }, revisionId: "rev_1",
    region: { x: 50, y: 25, width: 400, height: 300 }, zoom: 2, devicePixelRatio: 2, width: MAX_CAPTURE_EDGE, height: 1176,
    scale: MAX_CAPTURE_EDGE / 400, downscale: MAX_CAPTURE_EDGE / 1600,
  });
});

test("選択枠やガイドは既定では隠し、includeOverlays で写す。浮かせたチップはどちらでも隠す", async () => {
  const hidden = fakeEnvironment();
  assert.ok(Result.isSuccess(await createCanvasCapture(fakeSource().source, hidden.environment)()));
  assert.deepEqual(hidden.events, ["hide", "settle", "snapshot", "restore"]);
  const shown = fakeEnvironment();
  assert.ok(Result.isSuccess(await createCanvasCapture(fakeSource().source, shown.environment)({ includeOverlays: true })));
  assert.deepEqual(shown.events, ["hide-chrome", "settle", "snapshot", "restore"]);
});

test("OS の撮影に失敗したら理由を返し、隠した表示を戻す", async () => {
  const { environment, events } = fakeEnvironment({ snapshot: () => Promise.reject(new Error("この OS では編集画面を撮影できません")) });
  const capture = createCanvasCapture(fakeSource().source, environment);
  const result = await capture();
  assert.ok(Result.isFailure(result));
  assert.equal(result.error.message, "この OS では編集画面を撮影できません");
  assert.deepEqual(events, ["hide", "settle", "restore"]);
});

test("キャンバスが無いときと、撮影中に重ねて呼んだときはエラーにする", async () => {
  const hidden = createCanvasCapture({ ...fakeSource().source, view: () => null }, fakeEnvironment().environment);
  const missing = await hidden();
  assert.ok(Result.isFailure(missing));
  assert.equal(missing.error.message, "キャンバスを表示できません");

  let finish = () => {};
  const { environment } = fakeEnvironment({ snapshot: () => new Promise((done) => { finish = () => done(new ArrayBuffer(0)); }) });
  const capture = createCanvasCapture(fakeSource().source, environment);
  const first = capture();
  const second = await capture();
  assert.ok(Result.isFailure(second));
  assert.equal(second.error.message, "前の撮影が終わっていません");
  await new Promise((done) => setTimeout(done, 0));
  finish();
  assert.ok(Result.isSuccess(await first));
});

test("MCP の capture_canvas は画像と照合用の数値を返し、文書・履歴・未保存状態を変えない", { timeout: 20000 }, async () => {
  const instanceId = randomUUID();
  const token = randomUUID();
  const session = createDocumentSession();
  let history = createHistory(document(rectangle({ name: "カード" })), true);
  const api = createAgentApi({ getDocument: () => history.present, getHistory: () => history, getSelectedId: () => null,
    apply(next) { history = commit(history, next); } });
  const { environment } = fakeEnvironment();
  let captures = 0;
  let afterCapture = () => {};
  const capture = createCanvasCapture(fakeSource([], () => history.presentRevisionId).source, environment);
  const http = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString());
    const result = payload.method === "capture_canvas"
      ? await dispatchCaptureRequest(() => session.info(), payload, async (options) => { captures += 1; const result = await capture(options); afterCapture(); return result; })
      : dispatchSessionRequest(api, session.info(), payload);
    if (payload.method === "get_instance_info" && result.ok) result.data = { ...result.data as object, instanceId, pid: process.pid };
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(result));
  });
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
  const directory = await mkdtemp(join(tmpdir(), "nodi-capture-"));
  await writeFile(join(directory, `${instanceId}.json`), JSON.stringify({ instanceId, pid: process.pid, port: (http.address() as { port: number }).port, token }));
  const client = new Client({ name: "nodi-test", version: "0.1.0" });
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [resolve("scripts/mcp-server.ts")],
      env: { ...process.env, NODI_INSTANCES_DIR: directory }, stderr: "pipe" }));
    const documentSessionId = session.info().documentSessionId;
    await client.callTool({ name: "select_instance", arguments: { instanceId, documentSessionId } });
    const before = history;

    const captured = await client.callTool({ name: "capture_canvas", arguments: {} });
    assert.equal(captured.isError, false);
    const [image, details] = captured.content as [{ type: string; data: string; mimeType: string }, { type: string; text: string }];
    assert.deepEqual(image, { type: "image", data: fakePng(MAX_CAPTURE_EDGE, 1176), mimeType: "image/png" });
    assert.deepEqual(JSON.parse(details.text), {
      revisionId: before.presentRevisionId, region: { x: 50, y: 25, width: 400, height: 300 }, zoom: 2, devicePixelRatio: 2,
      width: MAX_CAPTURE_EDGE, height: 1176, scale: MAX_CAPTURE_EDGE / 400, downscale: MAX_CAPTURE_EDGE / 1600,
    });
    assert.equal(history, before);
    assert.equal(isDirty(history, history.present), false);

    const frame = await client.callTool({ name: "capture_canvas", arguments: { frameId: "nd_card" } });
    assert.equal(frame.isError, false);
    assert.deepEqual(JSON.parse((frame.content as [unknown, { text: string }])[1].text).region, FRAMES.nd_card);
    assert.equal(JSON.parse((frame.content as [unknown, { text: string }])[1].text).frameId, "nd_card");
    const missingFrame = await client.callTool({ name: "capture_canvas", arguments: { frameId: "missing" } });
    assert.equal(missingFrame.isError, true);
    assert.match((missingFrame.content as [{ text: string }])[0].text, /要素が見つかりません: missing/);

    const withOverlays = await client.callTool({ name: "capture_canvas", arguments: { includeOverlays: true } });
    assert.equal(withOverlays.isError, false);
    assert.equal((await client.callTool({ name: "capture_canvas", arguments: { includeOverlays: "yes" } })).isError, true);

    const unknownArgument = await client.callTool({ name: "capture_canvas", arguments: { scale: 2 } });
    assert.equal(unknownArgument.isError, true);

    // 文書が切り替わっていたら撮らずにエラーにする。
    session.replace("/designs/other.nodi");
    const changed = await client.callTool({ name: "capture_canvas", arguments: {} });
    assert.equal(changed.isError, true);
    assert.match((changed.content as [{ text: string }])[0].text, /文書が切り替わりました/);
    assert.equal(captures, 4);

    // 撮っているあいだに文書が切り替わったら、撮った画像を返さない。
    await client.callTool({ name: "select_instance", arguments: { instanceId, documentSessionId: session.info().documentSessionId } });
    afterCapture = () => session.replace("/designs/third.nodi");
    const switched = await client.callTool({ name: "capture_canvas", arguments: {} });
    assert.equal(switched.isError, true);
    assert.match((switched.content as [{ text: string }])[0].text, /文書が切り替わりました/);
    assert.equal(captures, 5);
  } finally {
    await client.close();
    await new Promise((done) => http.close(done));
    await rm(directory, { recursive: true, force: true });
  }
});
