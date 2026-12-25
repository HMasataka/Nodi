import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import type { Document } from "../src/document/types.ts";
import { useEditorActions } from "../src/pages/editor/hooks/useEditorActions.ts";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";
import { component, document, frame, image, instance, success } from "./support/factories.ts";

/** `initial` を開き、`selectedId` を選んだ編集画面の操作。 */
function editor(initial: Document, selectedId: string) {
  let session: ReturnType<typeof useEditorDocument>;
  let actions: ReturnType<typeof useEditorActions>;
  function Harness() {
    session = useEditorDocument();
    actions = useEditorActions(session, { playhead: 0, scrollProgress: 0 });
    if (session.design.children.length === 0) { session.recordDocument(initial); session.setSelectedIds([selectedId]); }
    return null;
  }
  renderToStaticMarkup(<Harness />);
  return { session: session!, actions: actions!, revisions: () => success(session!.agentApi.listRevisions()).revisions.length };
}

const filters = (brightness: number) => ({ filters: { brightness, contrast: 1, saturate: 1, grayscale: 0, sepia: 0, hueRotate: 0 } });
const brightnessOf = (value: Document) => (value.children[0] as ReturnType<typeof image>).style.filters.brightness;

test("色調整のドラッグは途中の値を文書に出し、離したときに履歴を1件だけ残す", () => {
  const { session, actions, revisions } = editor(document(image()), "image");
  const before = revisions();
  for (const value of [1.1, 1.2, 1.3]) {
    actions.inspector.onImageStylePreview(filters(value));
    assert.equal(brightnessOf(session.designRef.current), value);
    assert.equal(revisions(), before);
  }
  actions.inspector.onPreviewEnd(true);
  assert.equal(revisions(), before + 1);
  session.stepHistory("undo");
  assert.equal(brightnessOf(session.designRef.current), 1);
});

test("色調整のドラッグを取り消すと元の値に戻り、履歴を残さず、続けて編集できる", () => {
  const { session, actions, revisions } = editor(document(image()), "image");
  const before = revisions();
  actions.inspector.onImageStylePreview(filters(1.5));
  actions.inspector.onPreviewEnd(false);
  assert.equal(brightnessOf(session.designRef.current), 1);
  assert.equal(revisions(), before);
  actions.inspector.onImageStyle(filters(1.4));
  assert.equal(brightnessOf(session.designRef.current), 1.4);
});

test("インスタンスの上書きの色調整も、ドラッグ1回を履歴1件にする", () => {
  const photo = image({ id: "photo" });
  const initial = { ...document(instance({ id: "i" })), components: [component({ node: frame({ id: "root", children: [photo] }) })] };
  const { session, actions, revisions } = editor(initial, "i");
  const before = revisions();
  const handlers = actions.components.overrideInspector("i", "photo", photo);
  for (const value of [1.1, 1.2]) handlers.onImageStylePreview(filters(value));
  actions.inspector.onPreviewEnd(true);
  assert.equal(revisions(), before + 1);
  assert.deepEqual((session.designRef.current.children[0] as ReturnType<typeof instance>).overrides.photo, { style: { filters: { brightness: 1.2 } } });
});
