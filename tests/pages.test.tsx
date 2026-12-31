import assert from "node:assert/strict";
import { test } from "vitest";

import { createDocumentStore } from "../src/pages/editor/documentStore.ts";
import { createHistory } from "../src/document/history.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import type { Document } from "../src/document/types.ts";
import { LayersPanel } from "../src/pages/editor/components/organisms/LayersPanel/LayersPanel.tsx";
import { addNode, addPage, deleteNode, moveNodesToPage, movePage, removePage, renamePage, reorderNode, reparentNode } from "../src/document/commands/index.ts";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { document, failure, frame, rectangle, success } from "./support/factories.ts";
import { fakeEvent, mount } from "./support/mount.ts";
import { FIRST_PAGE, onPage } from "../src/document/pages.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const first = FIRST_PAGE.id;
const plain = () => document(frame({ id: "home", x: 10, y: 20, children: [rectangle({ id: "box", x: 5, y: 6 })] }), rectangle({ id: "back" }), rectangle({ id: "front" }));
/** 「back」だけを2ページ目に置いた文書。 */
function paged() {
  const added = success(addPage(plain(), "部品"));
  return { document: success(moveNodesToPage(added.document, ["back"], added.page.id)), second: added.page.id };
}
const idsOn = (document: Document, page: string) => onPage(document, page).children.map((node) => node.id);

test("ページを分けていない文書は今までと同じ形で保存し、分けた文書は読み直せる", () => {
  assert.equal(JSON.parse(success(serializeDocument(plain()))).pages, undefined);
  const { document: next, second } = paged();
  const saved = success(serializeDocument(next));
  assert.deepEqual(JSON.parse(saved).pages, [FIRST_PAGE, { id: second, name: "部品" }]);
  assert.deepEqual(success(parseDocument(saved)), next);
  const added = success(addPage(plain()));
  assert.deepEqual(success(removePage(added.document, added.page.id)), plain(), "名前のない1ページに戻ったら、元の形に戻す");
});

test("名前と順番を変え、ページを要素ごと削除する。最後の1ページは消せない", () => {
  const { document: next, second } = paged();
  const moved = success(movePage(success(renamePage(next, first, "画面")), second, 0));
  assert.deepEqual(moved.pages!.map((page) => page.name), ["部品", "画面"]);
  assert.deepEqual([idsOn(moved, first), idsOn(moved, second)], [["home", "front"], ["back"]]);
  const removed = success(removePage(moved, second));
  assert.deepEqual(removed.children.map((node) => node.id), ["home", "front"]);
  assert.match(failure(removePage(removed, first)).message, /最後のページ/);
  success(serializeDocument(removed));
});

test("中の要素を別のページへ移すと、見た目の位置を保って最上位に置く", () => {
  const { document: next, second } = paged();
  const moved = success(moveNodesToPage(next, ["box"], second));
  assert.deepEqual(idsOn(moved, second), ["back", "box"]);
  assert.partialDeepStrictEqual(moved.children.find((node) => node.id === "box"), { x: 15, y: 26, page: second });
  const returned = success(reparentNode(moved, "box", { parentId: "home" }));
  const home = returned.children.find((node) => node.id === "home");
  assert.equal(home?.type === "frame" && home.children[0].page, undefined, "フレームの中に入れたらページの印を外す");
  assert.equal(success(moveNodesToPage(next, ["back"], second)), next, "同じページなら変えない");
});

test("重なり順は同じページの中だけで変える", () => {
  const { document: next } = paged();
  const lowered = success(reorderNode(next, "front", "backward"));
  assert.deepEqual(idsOn(lowered, first), ["front", "home"]);
  assert.deepEqual(idsOn(success(reparentNode(next, "front", { parentId: null, index: 0 })), first), ["front", "home"]);
  assert.equal(success(reorderNode(next, "back", "back")), next);
});

test("ページの付け忘れ、ないページ、中の要素のページは保存できない", () => {
  const { document: next } = paged();
  const issue = (document: Document) => JSON.stringify(failure(serializeDocument(document)));
  assert.match(issue({ ...next, children: [rectangle({ id: "lost" })] }), /ページを指定してください/);
  assert.match(issue({ ...next, children: [rectangle({ id: "lost", page: "missing" })] }), /ページが見つかりません/);
  assert.match(issue(document(frame({ id: "outer", children: [rectangle({ page: first })] }))), /最上位の要素だけ/);
  assert.match(failure(addNode(next, { type: "rectangle", page: first, parentId: "home", x: 0, y: 0, width: 1, height: 1 })).message, /最上位に置くとき/);
});

test("選んだ要素のページを表示し、表示中のページが消えたら先頭のページに戻る", () => {
  const { document: next, second } = paged();
  const store = createDocumentStore();
  store.replace(createHistory(next, true), null);
  assert.equal(store.pageId(), first);
  store.setSelectedId("back");
  assert.equal(store.pageId(), second);
  store.setSelectedId(null);
  assert.equal(store.pageId(), second, "選択を外しても、表示するページは変えない");
  store.applyDocument(moveNodesToPage(store.design(), ["front"], second));
  assert.equal(store.pageId(), second);
  store.showPage(second);
  store.applyDocument(removePage(store.design(), second));
  assert.equal(store.pageId(), first);
  store.stepHistory("undo");
  assert.equal(store.pageId(), second);
  store.applyDocument(deleteNode(store.design(), "back"));
  assert.equal(store.pageId(), second);
});

test("MCP でページを一覧・追加・並べ替えし、指定したページに要素を置く", () => {
  const { api } = agentEditor(plain());
  const call = <T,>(method: string, input: object) => responseData<T>(dispatchAgentRequest(api, method, input));
  assert.deepEqual(call("list_pages", {}), { pages: [FIRST_PAGE], shownPage: first });
  const page = call<{ id: string }>("add_page", { name: "部品" });
  const added = call<{ id: string; page: string }>("add_element", { type: "frame", page: page.id, x: 0, y: 0, width: 10, height: 10 });
  assert.equal(added.page, page.id);
  assert.equal(call<{ page: string }>("add_element", { type: "rectangle", parentId: added.id, x: 0, y: 0, width: 5, height: 5 }).page, page.id);
  assert.equal(call<{ page: string }>("reparent_element", { id: "box", parentId: null, page: page.id }).page, page.id);
  assert.deepEqual(call<{ elements: { id: string; page: string }[] }>("get_state", {}).elements.filter((item) => item.page === first).map((item) => item.id), ["home", "back", "front"]);
  assert.deepEqual(call<{ pages: { name: string }[] }>("move_page", { id: page.id, index: 0 }).pages.map((item) => item.name), ["部品", "ページ 1"]);
  assert.deepEqual(call("remove_page", { id: page.id }), { pages: [FIRST_PAGE] });
});

test("ページの行を押して表示し、ダブルクリックで名前を変える", async () => {
  const calls: unknown[][] = [];
  const record = (name: string) => (...values: unknown[]) => { calls.push([name, ...values]); };
  const page = await mount(() => <LayersPanel nodes={[]} selectedId={null} onSelect={() => {}} onReorder={() => {}}
    pages={{ pages: [FIRST_PAGE, { id: "b", name: "部品" }], pageId: first, onSelect: record("select"), onAdd: record("add"), onRename: record("rename"), onMove: record("move"), onRemove: record("remove") }} />);
  const row = page.all((element) => element.props.className === "asset-row-name" && element.textContent === "部品")[0];
  await page.act(() => row.props.onClick());
  await page.act(() => row.props.onDoubleClick());
  const input = page.get("ページの名前");
  await page.act(() => input.props.onChange(fakeEvent(input, { currentTarget: { value: "Next" } })));
  await page.act(() => input.props.onKeyDown(fakeEvent(input, { key: "Enter" })));
  assert.deepEqual(calls, [["select", "b"], ["rename", "b", "Next"]]);
});
