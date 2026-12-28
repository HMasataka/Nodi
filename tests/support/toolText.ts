import assert from "node:assert/strict";
import type { CallToolResult } from "@modelcontextprotocol/client";

/** MCP のツールの応答の、先頭の文字の部分。 */
export function toolText(result: Pick<CallToolResult, "content">): string {
  const [content] = result.content;
  if (content?.type !== "text") assert.fail(`文字の応答を期待しましたが ${content?.type ?? "空"} でした`);
  return content.text;
}
