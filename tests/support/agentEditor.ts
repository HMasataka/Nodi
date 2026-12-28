import type { Document } from "../../src/document/types.ts";
import { type AgentApi, createAgentApi, type EditorPort } from "../../src/agent/api.ts";
import { commit, createHistory, type DocumentHistory } from "../../src/document/history.ts";

/** MCP の操作を受ける編集画面の代わり。編集は `history` に積まれる。`port` で、選択や計測などの受け答えを差し替える。 */
export function agentEditor(initial: Document, port: Partial<EditorPort> = {}) {
  const editor: { history: DocumentHistory; readonly document: Document; api: AgentApi } = {
    history: createHistory(initial, true),
    get document() { return editor.history.present; },
    api: createAgentApi({
      getDocument: () => editor.document, getHistory: () => editor.history, getSelectedId: () => null,
      apply: (next) => { editor.history = commit(editor.history, next); }, ...port,
    }),
  };
  return editor;
}
