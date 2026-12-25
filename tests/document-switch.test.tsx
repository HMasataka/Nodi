import assert from "node:assert/strict";
import { createRoot } from "react-dom/client";
import { act, type ReactNode } from "react";
import { beforeEach, test, vi } from "vitest";

import EditorPage from "../src/pages/editor/index.tsx";
import { serializeDocument } from "../src/persistence/format.ts";
import { document as designDocument, frame, path, rectangle, success } from "./support/factories.ts";

// 画面の各領域は、受け取った値だけを記録する部品に置き換え、EditorPage が渡す内容を確かめる。
const shown = vi.hoisted(() => ({ props: {} as Record<string, any>, files: new Map<string, string>(), openPath: "", notifyChange: () => {} }));
const region = vi.hoisted(() => (name: string) => ({ [name]: (props: object) => { shown.props[name] = props; return null as ReactNode; } }));

vi.mock("../src/pages/editor/components/organisms/Canvas", () => region("Canvas"));
vi.mock("../src/pages/editor/components/organisms/LayersPanel", () => region("LayersPanel"));
vi.mock("../src/pages/editor/components/organisms/AssetsPanel", () => ({ ...region("AssetsPanel"), fontFilesOf: () => [] }));
vi.mock("../src/pages/editor/components/organisms/Inspector", () => region("Inspector"));
vi.mock("../src/pages/editor/components/organisms/Timeline", () => region("Timeline"));
vi.mock("../src/pages/editor/components/organisms/PreviewStage", () => region("PreviewStage"));
vi.mock("../src/pages/editor/components/organisms/RecoveryDialog", () => region("RecoveryDialog"));
vi.mock("../src/pages/editor/components/molecules/FileChip", () => region("FileChip"));
vi.mock("../src/pages/editor/components/molecules/FloatingTools", () => region("FloatingTools"));
vi.mock("../src/pages/editor/components/molecules/ActionChip", () => region("ActionChip"));
vi.mock("../src/pages/editor/components/atoms/Segmented", () => region("Segmented"));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: async () => null }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("../src/ipc/recoveryFiles.ts", () => ({ recoveryFiles: { read: async () => null, write: async () => {}, clear: async () => {} } }));
vi.mock("../src/ipc/documentWatch.ts", () => ({
  documentWatch: { start: async () => {}, stop: async () => {}, onChange: async (handler: () => void) => { shown.notifyChange = handler; return () => {}; } },
}));
vi.mock("../src/ipc/documentFiles.ts", () => ({
  documentFiles: { pickOpen: async () => shown.openPath, read: async (file: string) => shown.files.get(file)! },
}));

/** 枠の `main` と `div` を置くだけの、React が使う最小限の DOM。 */
class FakeElement extends EventTarget {
  nodeType = 1; namespaceURI = "http://www.w3.org/1999/xhtml"; style = {}; childNodes: FakeElement[] = [];
  constructor(readonly tagName: string, readonly ownerDocument: unknown) { super(); }
  appendChild(child: FakeElement) { this.childNodes.push(child); return child; }
  removeChild(child: FakeElement) { this.childNodes = this.childNodes.filter((node) => node !== child); return child; }
  insertBefore(child: FakeElement) { return this.appendChild(child); }
  setAttribute() {}
}

const contents = (name: string) => success(serializeDocument(designDocument(frame({ id: "screen", name, children: [rectangle(), path()] }))));

async function openPage() {
  const view = Object.assign(new EventTarget(), { HTMLIFrameElement: class {}, localStorage: { getItem: () => null, setItem() {} } });
  const page: EventTarget & Record<string, unknown> = Object.assign(new EventTarget(), { nodeType: 9, activeElement: null, defaultView: view });
  page.createElement = (tag: string) => new FakeElement(tag, page);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", view);
  vi.stubGlobal("document", page);
  await act(async () => { createRoot(new FakeElement("div", page) as unknown as Element).render(<EditorPage />); });
}
const run = (action: () => unknown) => act(async () => { await action(); });
const open = async (file: string) => { shown.openPath = file; await run(() => shown.props.FileChip.onOpen()); };

beforeEach(() => { shown.props = {}; shown.files.clear(); });

/** 同じ ID の要素を持つ文書で、文書に属する状態と属さない状態の両方を変えておく。 */
async function editedPage() {
  shown.files.set("/a.nodi", contents("文書A"));
  shown.files.set("/b.nodi", contents("文書B"));
  await openPage();
  await open("/a.nodi");
  await run(() => shown.props.FloatingTools.onToggleTimeline());
  await run(() => shown.props.ActionChip.onToggleRightPanel());
  await run(() => shown.props.LayersPanel.onSelect("screen"));
  await run(() => shown.props.Timeline.onScrollProgress(0.5));
  await run(() => shown.props.Timeline.onSelectAnimation("animation"));
  await run(() => shown.props.Timeline.playback.seek(300));
  await run(() => {
    const event = { button: 0, pointerId: 1, preventDefault() {}, stopPropagation() {}, currentTarget: { setPointerCapture() {} } };
    shown.props.Canvas.onPathPointPointerDown(event, path(), 1, "anchor");
    shown.props.Canvas.onPathPointPointerUp(1);
  });
  await run(() => shown.props.ActionChip.onTogglePreview());
  await run(() => shown.props.FloatingTools?.onDrawToolChange("rectangle"));
  assert.equal(shown.props.ActionChip.previewing, true);
  assert.equal(shown.props.Timeline.scrollProgress, 0.5);
  assert.equal(shown.props.Timeline.activeAnimationId, "animation");
  assert.deepEqual(shown.props.Canvas.selectedPathPoint, { nodeId: "path", index: 1 });
}

async function assertFreshDocument(name: string) {
  assert.equal(shown.props.LayersPanel.nodes[0].name, name);
  assert.equal(shown.props.Canvas.selectedPathPoint, null);
  assert.equal(shown.props.Timeline.scrollProgress, 0);
  assert.equal(shown.props.Timeline.activeAnimationId, null);
  assert.equal(shown.props.Timeline.playback.playhead, 0);
  // 同じ ID の要素を選び直しても、前の文書のプレビューが開かない。
  await run(() => shown.props.LayersPanel.onSelect("screen"));
  assert.equal(shown.props.ActionChip.previewing, false);
  // 文書に属さない、パネルの開閉と選んだツールは残る。
  assert.equal(shown.props.ActionChip.rightPanelOpen, false);
  assert.equal(shown.props.FloatingTools.timelineOpen, true);
  assert.equal(shown.props.FloatingTools.drawTool, "rectangle");
}

test("別の文書を開くと前の文書の画面の状態が消え、パネルの開閉と選んだツールは残る", async () => {
  await editedPage();
  await open("/b.nodi");
  await assertFreshDocument("文書B");
});

test("外部の変更で再読み込みしたときも、前の文書の画面の状態が残らない", async () => {
  await editedPage();
  shown.files.set("/a.nodi", contents("更新後"));
  await run(() => shown.notifyChange());
  await assertFreshDocument("更新後");
});
