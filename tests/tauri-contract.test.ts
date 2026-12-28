import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { test } from "vitest";
import { tmpdir } from "node:os";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";

import { createDocumentSession } from "../src/agent/sessionBridge.ts";
import { APP_IDENTIFIER, createNodiRequest, MAX_REQUEST_BYTES, REQUEST_TIMEOUT_MS } from "../scripts/nodi-instances.ts";
import { MAX_FONT_SOURCE_LENGTH, MAX_IMAGE_SOURCE_LENGTH } from "../src/document/types.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

async function readSources(directory: string, extension: RegExp): Promise<string> {
  const files = (await readdir(join(root, directory), { recursive: true })).filter((file) => extension.test(file));
  return (await Promise.all(files.sort().map((file) => readFile(join(root, directory, file), "utf8")))).join("\n");
}

const rust = await readSources("src-tauri/src", /\.rs$/);
const screen = await readSources("src", /\.tsx?$/);
const mcpServer = await readSources("scripts", /\.ts$/);

const unique = (matches: Iterable<RegExpMatchArray>) => [...new Set([...matches].map((match) => match[1]))].sort();

function rustValue(pattern: RegExp): string {
  const match = pattern.exec(rust);
  assert.ok(match, `src-tauri/src に ${pattern} が見つかりません`);
  return match[1];
}

const rustNumber = (pattern: RegExp) => Number(rustValue(pattern).replaceAll("_", ""));
const rustString = (name: string) => rustValue(new RegExp(`const ${name}: &str = "([^"]+)"`));

test("画面が呼び出すコマンドと、アプリが登録するコマンドが一致する", () => {
  const registered = rustValue(/generate_handler!\[([^\]]+)\]/).split(",").map((path) => path.trim().split("::").pop() ?? "").filter(Boolean);
  const invoked = unique(screen.matchAll(/\binvoke(?:<[^(]*>)?\(\s*"([^"]+)"/g));
  assert.ok(invoked.length > 0);
  assert.deepEqual(invoked, registered.sort());
});

test("アプリが送るイベントと、画面が受けるイベントが一致する", () => {
  const sent = unique(rust.matchAll(/"(nodi:[^"]+)"/g));
  assert.ok(sent.length > 0);
  assert.deepEqual(unique(screen.matchAll(/"(nodi:[^"]+)"/g)), sent);
});

test("MCP サーバーは、アプリの識別子のフォルダから登録ファイルを探す", async () => {
  const config = JSON.parse(await readFile(join(root, "src-tauri/tauri.conf.json"), "utf8")) as { identifier: string };
  assert.equal(APP_IDENTIFIER, config.identifier);
  const directory = rustValue(/config_dir\.join\("([^"]+)"\)/);
  assert.ok(mcpServer.includes(`join(configDir, APP_IDENTIFIER, "${directory}")`));
});

test("MCP サーバーは、アプリが書く形の登録ファイルを読める", async () => {
  // 見本は、アプリの書き込みのテスト（src-tauri/src/mcp_registry.rs）と共用する。
  const sample = JSON.parse(await readFile(join(root, "tests/fixtures/instance-registration.json"), "utf8")) as { instanceId: string; pid: number; token: string };
  const tokens: unknown[] = [];
  const http = createServer((request, response) => {
    tokens.push(request.headers["x-nodi-token"]);
    response.end(JSON.stringify({ ok: true, data: { ...createDocumentSession().info(), instanceId: sample.instanceId, pid: sample.pid } }));
  });
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
  const directory = await mkdtemp(join(tmpdir(), "nodi-registration-"));
  try {
    const { port } = http.address() as { port: number };
    await writeFile(join(directory, `${sample.instanceId}.json`), JSON.stringify({ ...sample, port }));
    const listed = (await createNodiRequest(directory)("list_instances")).data as { instances: { instanceId: string }[]; unavailable: number };
    assert.deepEqual(listed.instances.map((instance) => instance.instanceId), [sample.instanceId]);
    assert.deepEqual(tokens, [sample.token]);
  } finally {
    await new Promise((done) => http.close(done));
    await rm(directory, { recursive: true, force: true });
  }
});

test("要求の大きさの上限が両側で同じで、最大のフォントと画像が収まる", () => {
  assert.equal(MAX_REQUEST_BYTES, rustNumber(/const MAX_REQUEST_BYTES: usize = ([\d_]+)/));
  // 本文には、データのほかに宛先・操作名・配置などが入る。
  const envelope = 10_000;
  assert.ok(Math.max(MAX_FONT_SOURCE_LENGTH, MAX_IMAGE_SOURCE_LENGTH) + envelope <= MAX_REQUEST_BYTES);
});

test("MCP サーバーは、アプリが画面の応答を待つ時間より長く待つ", () => {
  assert.ok(REQUEST_TIMEOUT_MS > rustNumber(/const EDITOR_TIMEOUT: Duration = Duration::from_secs\(([\d_]+)\)/) * 1000);
});

test("存在を確認する操作と、選択を外す失敗の種類の名前が両側で同じ", () => {
  assert.ok(mcpServer.includes(`send(registration, "${rustString("INSTANCE_INFO_METHOD")}"`));
  assert.ok(mcpServer.includes(`response.code === "${rustString("TARGET_UNAVAILABLE")}"`));
});
