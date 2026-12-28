import assert from "node:assert/strict";
import { test } from "vitest";

import { openEditorPage } from "./support/editorPage.tsx";
import { serializeDocument } from "../src/persistence/format.ts";
import { document as designDocument, frame, path, rectangle, success } from "./support/factories.ts";

const contents = (name: string) => success(serializeDocument(designDocument(frame({ id: "screen", name, children: [rectangle(), path()] }))));

type Page = Awaited<ReturnType<typeof openEditorPage>>;

/** 同じ ID の要素を持つ文書で、文書に属する状態と属さない状態の両方を変えておく。 */
async function editedPage() {
  const page = await openEditorPage({ "/a.nodi": contents("文書A"), "/b.nodi": contents("文書B") });
  await page.open("/a.nodi");
  await page.act(() => page.props.FloatingTools.onToggleTimeline());
  await page.act(() => page.props.ActionChip.onToggleRightPanel());
  await page.act(() => page.props.LayersPanel.onSelect("screen"));
  await page.act(() => page.props.Timeline.onScrollProgress(0.5));
  await page.act(() => page.props.Timeline.onSelectAnimation("animation"));
  await page.act(() => page.props.Timeline.playback.seek(300));
  await page.act(() => {
    const event = { button: 0, pointerId: 1, preventDefault() {}, stopPropagation() {}, currentTarget: { setPointerCapture() {} } };
    page.props.Canvas.onPathPointPointerDown(event, path(), 1, "anchor");
    page.props.Canvas.onPathPointPointerUp(1);
  });
  await page.act(() => page.props.ActionChip.onTogglePreview());
  await page.act(() => page.props.FloatingTools?.onDrawToolChange("rectangle"));
  assert.equal(page.props.ActionChip.previewing, true);
  assert.equal(page.props.Timeline.scrollProgress, 0.5);
  assert.equal(page.props.Timeline.activeAnimationId, "animation");
  assert.deepEqual(page.props.Canvas.selectedPathPoint, { nodeId: "path", index: 1 });
  return page;
}

async function assertFreshDocument(page: Page, name: string) {
  assert.equal(page.props.LayersPanel.nodes[0].name, name);
  assert.equal(page.props.Canvas.selectedPathPoint, null);
  assert.equal(page.props.Timeline.scrollProgress, 0);
  assert.equal(page.props.Timeline.activeAnimationId, null);
  assert.equal(page.props.Timeline.playback.playhead, 0);
  // 同じ ID の要素を選び直しても、前の文書のプレビューが開かない。
  await page.act(() => page.props.LayersPanel.onSelect("screen"));
  assert.equal(page.props.ActionChip.previewing, false);
  // 文書に属さない、パネルの開閉と選んだツールは残る。
  assert.equal(page.props.ActionChip.rightPanelOpen, false);
  assert.equal(page.props.FloatingTools.timelineOpen, true);
  assert.equal(page.props.FloatingTools.drawTool, "rectangle");
}

test("別の文書を開くと前の文書の画面の状態が消え、パネルの開閉と選んだツールは残る", async () => {
  const page = await editedPage();
  await page.open("/b.nodi");
  await assertFreshDocument(page, "文書B");
});

test("外部の変更で再読み込みしたときも、前の文書の画面の状態が残らない", async () => {
  const page = await editedPage();
  await page.changeOutside("/a.nodi", contents("更新後"));
  await assertFreshDocument(page, "更新後");
});
