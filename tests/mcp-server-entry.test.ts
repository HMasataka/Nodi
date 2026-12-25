import assert from "node:assert/strict";
import { test } from "vitest";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mkdtemp, rm, symlink } from "node:fs/promises";

import { build } from "vite";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

async function listToolNames(script: string, instancesDirectory: string) {
  const client = new Client({ name: "nodi-test", version: "0.1.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [script],
    env: { ...process.env, NODI_INSTANCES_DIR: instancesDirectory },
    stderr: "pipe",
  });
  try {
    await client.connect(transport);
    return (await client.listTools()).tools.map((tool) => tool.name);
  } finally {
    await client.close();
  }
}

test("実体と異なるパスから MCP サーバーを起動しても応答する", { timeout: 20000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "nodi-mcp-entry-"));
  try {
    const linkedScript = join(directory, "mcp-server.ts");
    await symlink(resolve("scripts/mcp-server.ts"), linkedScript);
    assert.ok((await listToolNames(linkedScript, directory)).includes("list_instances"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("同梱用にまとめた MCP サーバーは、node_modules のない場所から起動しても元と同じツールを返す", { timeout: 30000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "nodi-mcp-bundle-"));
  try {
    await build({ configFile: resolve("vite.mcp.config.ts"), logLevel: "silent", build: { outDir: directory } });
    const bundled = await listToolNames(join(directory, "nodi-mcp.mjs"), directory);
    assert.deepEqual(bundled, await listToolNames(resolve("scripts/mcp-server.ts"), directory));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
