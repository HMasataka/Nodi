import { defineConfig } from "vite";

// MCP サーバーを依存パッケージごと 1 ファイルにまとめ、配布用のアプリに同梱する（src-tauri/tauri.release.conf.json）。
export default defineConfig({
  publicDir: false,
  build: {
    ssr: "scripts/mcp-server.ts",
    outDir: "dist-mcp",
    emptyOutDir: true,
    target: "node22",
    rolldownOptions: { output: { format: "es", entryFileNames: "nodi-mcp.mjs" } },
  },
  ssr: { target: "node", noExternal: true },
});
