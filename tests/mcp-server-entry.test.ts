import assert from "node:assert/strict";
import { test } from "vitest";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mkdtemp, rm, symlink } from "node:fs/promises";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

test("実体と異なるパスから MCP サーバーを起動しても応答する", { timeout: 20000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "nodi-mcp-entry-"));
  const linkedScript = join(directory, "mcp-server.ts");
  await symlink(resolve("scripts/mcp-server.ts"), linkedScript);
  const client = new Client({ name: "nodi-test", version: "0.1.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [linkedScript],
    env: { ...process.env, NODI_INSTANCES_DIR: directory },
    stderr: "pipe",
  });
  try {
    await client.connect(transport);
    const tools = await client.listTools();
    assert.ok(tools.tools.some((tool) => tool.name === "list_instances"));
  } finally {
    await client.close();
    await rm(directory, { recursive: true, force: true });
  }
});
