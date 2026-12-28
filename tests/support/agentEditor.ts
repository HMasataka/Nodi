import type { AgentResponse } from "../../src/agent/bridge.ts";
import assert from "node:assert/strict";
import { type AgentApi, createAgentApi, type EditorPort, type ElementReference } from "../../src/agent/api.ts";
import { commit, createHistory, type DocumentHistory } from "../../src/document/history.ts";
import type { Document, DocumentNode } from "../../src/document/types.ts";

type StyledNode = Extract<DocumentNode, { style: unknown }>;
type Styles = { [Node in StyledNode as Node["type"]]: Node["style"] };

/** MCP が返す要素の種類を確かめて、その種類の見た目を読む。 */
export function styleOf<Type extends StyledNode["type"]>(element: Pick<ElementReference, "type" | "style">, type: Type): Styles[Type] {
  if (element.type !== type || !element.style) assert.fail(`${type} を期待しましたが ${element.type} でした`);
  return element.style as Styles[Type];
}

/** 成功した MCP の応答の中身。応答の型は操作ごとに決まらないので、要素の情報のほかは呼び出し側が型を指定する。 */
export function responseData<Data = ElementReference>(response: AgentResponse): Data {
  if (!response.ok) assert.fail(`成功を期待しましたが失敗しました: ${response.error}`);
  return response.data as Data;
}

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
