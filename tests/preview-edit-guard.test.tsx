import assert from "node:assert/strict";
import { test } from "vitest";

import { renderHookOnce } from "./support/renderHook.tsx";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";
import { rectangle, success } from "./support/factories.ts";

test("ドラッグのプレビュー中はMCPと直接編集・ファイル操作を拒否し、終了後だけ再開する", async () => {
  const session = renderHookOnce(useEditorDocument);
  const original = session.editor.design();
  session.editor.beginPreview();
  session.editor.previewDocument({ ...original, children: [rectangle()] });
  assert.equal(success(session.agentApi.getState()).document.children.length, 1);
  for (const result of [
    session.agentApi.add({ type: "rectangle", x: 0, y: 0, width: 10, height: 10 }),
    session.agentApi.setRotation("rectangle", 30),
    session.agentApi.delete("rectangle"),
    session.agentApi.duplicate("rectangle"),
  ]) assert.match(result.type === "Failure" ? result.error.message : "", /ドラッグ中/);
  const preview = session.editor.design();
  session.editor.recordDocument({ ...preview, children: [] });
  await session.files.save();
  await session.files.open();
  assert.equal(session.editor.design(), preview);
  assert.equal(success(session.agentApi.listRevisions()).revisions.length, 1);
  session.editor.finishPreview(false);
  assert.equal(session.editor.design(), original);
  success(session.agentApi.add({ type: "rectangle", x: 0, y: 0, width: 10, height: 10 }));
  assert.equal(success(session.agentApi.listRevisions()).revisions.length, 2);
});
