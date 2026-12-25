import assert from "node:assert/strict";
import { test } from "vitest";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mkdtemp, readFile, rm, symlink } from "node:fs/promises";

import { build } from "vite";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

import { BATCH_EXCLUDED_METHODS, MAX_BATCH_OPERATIONS } from "../src/agent/contracts.ts";

async function describeServer(script: string, instancesDirectory: string) {
  const client = new Client({ name: "nodi-test", version: "0.1.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [script],
    env: { ...process.env, NODI_INSTANCES_DIR: instancesDirectory },
    stderr: "pipe",
  });
  try {
    await client.connect(transport);
    return { version: client.getServerVersion()?.version, tools: (await client.listTools()).tools };
  } finally {
    await client.close();
  }
}

test("実体と異なるパスから MCP サーバーを起動しても応答する", { timeout: 20000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "nodi-mcp-entry-"));
  try {
    const linkedScript = join(directory, "mcp-server.ts");
    await symlink(resolve("scripts/mcp-server.ts"), linkedScript);
    assert.ok((await describeServer(linkedScript, directory)).tools.some((tool) => tool.name === "list_instances"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("同梱用にまとめた MCP サーバーは、node_modules のない場所から起動しても元と同じツールと、アプリと同じ版を返す", { timeout: 30000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "nodi-mcp-bundle-"));
  try {
    await build({ configFile: resolve("vite.mcp.config.ts"), logLevel: "silent", build: { outDir: directory } });
    const bundled = await describeServer(join(directory, "nodi-mcp.mjs"), directory);
    assert.deepEqual(bundled, await describeServer(resolve("scripts/mcp-server.ts"), directory));
    const { version } = JSON.parse(await readFile(resolve("package.json"), "utf8")) as { version: string };
    assert.equal(bundled.version, version);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("batch の説明に、件数の上限と入れられない操作がすべて書かれている", { timeout: 20000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "nodi-mcp-batch-"));
  try {
    const { tools } = await describeServer(resolve("scripts/mcp-server.ts"), directory);
    const description = tools.find((tool) => tool.name === "batch")?.description ?? "";
    for (const value of [`${MAX_BATCH_OPERATIONS} 件`, ...BATCH_EXCLUDED_METHODS]) assert.ok(description.includes(value), value);
    for (const method of BATCH_EXCLUDED_METHODS) assert.ok(tools.some((tool) => tool.name === method), method);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
