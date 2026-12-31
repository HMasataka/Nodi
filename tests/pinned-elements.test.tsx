import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";

import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import type { FrameNode } from "../src/document/types.ts";
import { openEditorPage } from "./support/editorPage.tsx";
import { PreviewStage } from "../src/pages/editor/components/organisms/PreviewStage/PreviewStage.tsx";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { splitPinned } from "../src/document/pinned.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { component, document, frame, instance, rectangle, success } from "./support/factories.ts";
import { type FakeElement, mount } from "./support/mount.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

beforeEach(() => { vi.stubGlobal("requestAnimationFrame", () => 1); vi.stubGlobal("cancelAnimationFrame", () => {}); });

const page = (): FrameNode => frame({ id: "page", name: "画面", width: 390, height: 2000, children: [
  rectangle({ id: "header", name: "上のバー", y: 10, height: 60, pinnedEdge: "top" }),
  frame({ id: "body", name: "本文", y: 100, height: 1700, children: [rectangle({ id: "inner", name: "中身" })] }),
  instance({ id: "tabs", name: "下のメニュー", componentRef: "tabs-definition", y: 1920, height: 80, pinnedEdge: "bottom" }),
] });
const design = () => ({ ...document(page()), components: [component({ id: "tabs-definition", node: frame({ id: "tabs-root", pinnedEdge: "top" }) })] });

test("固定する要素を、画面の端からの距離を保って分ける。マスクに関わる要素は分けない", () => {
  const screen = resolveDocumentInstances(design()).children[0] as FrameNode;
  const { scrolled, pinned } = splitPinned(screen, 844);
  assert.deepEqual(scrolled.children.map(({ id }) => id), ["body"]);
  assert.deepEqual([pinned!.height, pinned!.children.map(({ id, y }) => [id, y])], [844, [["header", 10], ["tabs", 764]]]);
  const masked = frame({ children: [rectangle({ id: "mask", isMask: true, pinnedEdge: "top" }), rectangle({ id: "cut", pinnedEdge: "top" })] });
  assert.deepEqual(splitPinned(masked, 100), { scrolled: masked, pinned: null });
  assert.equal((resolveDocumentInstances({ ...design(), children: [instance({ id: "plain", componentRef: "tabs-definition" })] }).children[0]).pinnedEdge, undefined);
});

test("高さを指定したプレビューでだけ、固定した要素をスクロールしない層に描く", async () => {
  const doc = design();
  const view = await mount(() => <PreviewStage design={doc} frame={doc.children[0] as FrameNode} onClose={() => {}} />);
  const find = (match: (element: FakeElement) => boolean) => view.all(match)[0];
  const layer = () => find(({ props }) => props.className === "preview-pinned");
  assert.equal(layer(), undefined);
  assert.equal(view.get("下のメニュー").props.style.top, 1920);
  const field = () => find(({ props }) => props.placeholder === "全体");
  await view.act(() => field().props.onFocus?.({ currentTarget: field(), target: field() }));
  await view.act(() => field().props.onChange({ currentTarget: { value: "844" }, target: { value: "844" } }));
  await view.act(() => field().props.onBlur({ currentTarget: { value: "844" }, target: { value: "844" } }));
  const labels = layer().descendants.map(({ props }) => props["aria-label"]).filter(Boolean);
  assert.deepEqual(labels, ["画面", "上のバー", "下のメニュー"]);
  assert.equal(view.get("下のメニュー").props.style.top, 764);
  assert.equal(find(({ props }) => props.className === "preview-content").props.style.height, 2000);
});

test("プロパティの欄は最上位のフレームの直接の子にだけ出し、変更は取り消せる", async () => {
  const editor = await openEditorPage({ "/a.nodi": success(serializeDocument(design())) });
  await editor.open("/a.nodi");
  const inspector = () => editor.props.Inspector;
  await editor.act(() => editor.props.LayersPanel.onSelect("inner", false));
  assert.equal(inspector().pinnable, false);
  await editor.act(() => editor.props.LayersPanel.onSelect("body", false));
  assert.equal(inspector().pinnable, true);
  await editor.act(() => inspector().onPinnedEdge("bottom"));
  assert.equal(inspector().selected.pinnedEdge, "bottom");
  await editor.act(() => editor.props.FileChip.onUndo());
  assert.equal(inspector().selected.pinnedEdge, undefined);
});

test("MCP の set_pinned_edge で付け外しし、直接の子でない要素は断る。保存して開いても残る", () => {
  const editor = agentEditor(design());
  const request = (args: object) => dispatchAgentRequest(editor.api, "set_pinned_edge", args);
  assert.equal(responseData(request({ id: "body", edge: "top" })).pinnedEdge, "top");
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal(responseData(request({ id: "body", edge: null })).pinnedEdge, undefined);
  const unchanged = editor.document;
  for (const args of [{ id: "inner", edge: "top" }, { id: "page", edge: "top" }, { id: "body", edge: "left" }, { id: "missing", edge: "top" }]) assert.equal(request(args).ok, false, JSON.stringify(args));
  assert.equal(editor.document, unchanged);
});
