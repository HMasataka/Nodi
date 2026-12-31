import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";

import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document, frame, rectangle } from "./support/factories.ts";

afterEach(() => { vi.unstubAllGlobals(); });

test("まとめて実行の応答は、変えた要素の情報だけを作る（文書の要素の数に比例させない）", () => {
  const clonesFor = (existing: number) => {
    const editor = agentEditor(document(frame({ id: "page", name: "画面", children: Array.from({ length: existing }, (_, index) => rectangle({ id: `n${index}` })) })));
    const operations = Array.from({ length: 10 }, (_, index) => ({ method: "add_element", args: { type: "rectangle", name: `追加${index}`, parentId: "page", x: index, y: 0, width: 10, height: 10 } }));
    const clone = vi.fn(structuredClone);
    vi.stubGlobal("structuredClone", clone);
    const { results } = responseData<{ results: { path: string; parentId: string }[] }>(dispatchAgentRequest(editor.api, "batch", { operations }));
    vi.unstubAllGlobals();
    assert.deepEqual([results[9].path, results[9].parentId], ["画面 › 追加9", "page"]);
    return clone.mock.calls.length;
  };
  assert.equal(clonesFor(200), clonesFor(0));
});
