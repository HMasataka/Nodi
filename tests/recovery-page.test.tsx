import assert from "node:assert/strict";
import { test } from "vitest";

import { fakeEvent } from "./support/mount.ts";
import { openEditorPage } from "./support/editorPage.tsx";
import type { RecoveryFileAccess } from "../src/persistence/recovery.ts";
import { serializeDocument } from "../src/persistence/format.ts";
import { document as designDocument, frame, success } from "./support/factories.ts";

type Page = Awaited<ReturnType<typeof openEditorPage>>;

const ORIGINAL = "/designs/a.nodi";
const contents = (name: string) => success(serializeDocument(designDocument(frame({ id: "screen", name }))));
const draft = (name: string) => JSON.stringify({ version: 1, sourcePath: ORIGINAL, contents: contents(name) });

/** メモリ上の復元データ。 */
function recoveryData(initial: string | null) {
  const file: { data: string | null; access: RecoveryFileAccess } = { data: initial, access: {
    read: async () => file.data,
    write: async (data) => { file.data = data; },
    clear: async () => { file.data = null; },
  } };
  return file;
}

const names = (page: Page) => page.props.LayersPanel.nodes.map((node: { name: string }) => node.name);
const savedNames = (data: string | null) => JSON.parse(JSON.parse(data!).contents).children.map((node: { name: string }) => node.name);
const texts = (page: Page, className: string) => page.all((element) => element.props.className === className).map((element) => element.textContent);
const click = (page: Page, text: string) => page.act(() => page.button(text).props.onClick());
const addRectangle = (page: Page, name: string) => page.request("add_element", { type: "rectangle", name, x: 0, y: 0, width: 10, height: 10 });

/** ダイアログの表示中に、ショートカットでファイルを開けず、MCP の編集とファイル操作も断ることを確かめる。 */
async function assertBlocked(page: Page) {
  await page.press("o", { ctrlKey: true });
  assert.equal(page.props.FileChip.filePath, null);
  for (const response of [await addRectangle(page, "追加"), await page.request("new_document"), await page.request("open_document", { path: ORIGINAL }), await page.request("save_document", { path: "/designs/b.nodi" })]) {
    assert.deepEqual(response, { ok: false, error: "復元データの確認が完了するまで操作できません" });
  }
  assert.deepEqual(names(page), []);
}

test("復元データを戻すと、元のファイルにつながない未保存の文書として開き、復元データは残す", async () => {
  const recovery = recoveryData(draft("編集中"));
  const page = await openEditorPage({ [ORIGINAL]: contents("保存済み") }, recovery.access);
  assert.deepEqual(texts(page, "dialog-title"), ["未保存の編集が見つかりました"]);
  assert.deepEqual(texts(page, "dialog-path"), [`元のファイル: ${ORIGINAL}`]);
  await assertBlocked(page);
  await click(page, "編集を復元");
  assert.deepEqual(texts(page, "dialog-title"), []);
  assert.deepEqual(names(page), ["編集中"]);
  assert.equal(page.props.FileChip.isDirty, true);
  assert.equal(page.props.FileChip.filePath, null);
  assert.equal(page.props.FileChip.canUndo, false);
  assert.deepEqual(savedNames(recovery.data), ["編集中"]);
  assert.equal((await addRectangle(page, "追加")).ok, true);
  assert.deepEqual(names(page), ["編集中", "追加"]);
  assert.deepEqual(savedNames(recovery.data), ["編集中", "追加"]);
});

test("復元データを破棄すると、データを消して空の文書で始め、その後の編集は復元データに残す", async () => {
  const recovery = recoveryData(draft("編集中"));
  const page = await openEditorPage({}, recovery.access);
  await click(page, "破棄して開始");
  assert.deepEqual(texts(page, "dialog-title"), []);
  assert.deepEqual(names(page), []);
  assert.equal(page.props.FileChip.isDirty, false);
  assert.equal(recovery.data, null);
  await addRectangle(page, "追加");
  assert.deepEqual(savedNames(recovery.data), ["追加"]);
});

test("復元データを読み取れないときは理由を示し、破棄するまで操作を受け付けず、データも消さない", async () => {
  const recovery = recoveryData("壊れたデータ");
  const page = await openEditorPage({ [ORIGINAL]: contents("保存済み") }, recovery.access);
  const alert = () => page.all((element) => element.props.role === "alert").map((element) => element.textContent);
  assert.deepEqual(texts(page, "dialog-title"), ["復元データを読み取れません"]);
  assert.deepEqual(alert(), ["復元データの JSON が壊れています"]);
  await assertBlocked(page);
  assert.equal(recovery.data, "壊れたデータ");
  await click(page, "破棄して開始");
  assert.deepEqual(texts(page, "dialog-title"), []);
  assert.equal(recovery.data, null);
  await page.open(ORIGINAL);
  assert.deepEqual(names(page), ["保存済み"]);
});

test("破棄に失敗したら理由を示してダイアログを残し、もう一度破棄できる", async () => {
  const recovery = recoveryData(draft("編集中"));
  let writable = false;
  const page = await openEditorPage({ [ORIGINAL]: contents("保存済み") }, { ...recovery.access, clear: async () => writable ? recovery.access.clear() : Promise.reject(new Error("書き込めません")) });
  await click(page, "破棄して開始");
  assert.deepEqual(page.all((element) => element.props.role === "alert").map((element) => element.textContent), ["復元データを破棄できません: 書き込めません"]);
  await assertBlocked(page);
  writable = true;
  await click(page, "破棄して開始");
  assert.deepEqual(texts(page, "dialog-title"), []);
  assert.equal(recovery.data, null);
});

test("復元データを探している間は操作を受け付けず、見つからなければそのまま始める", async () => {
  let finish: (data: string | null) => void = () => {};
  const recovery = recoveryData(null);
  const page = await openEditorPage({ [ORIGINAL]: contents("保存済み") }, { ...recovery.access, read: () => new Promise((resolve) => { finish = resolve; }) });
  assert.deepEqual(texts(page, "dialog-title"), ["作業内容を確認中"]);
  await assertBlocked(page);
  await page.act(() => finish(null));
  assert.deepEqual(texts(page, "dialog-title"), []);
  await page.press("o", { ctrlKey: true });
  assert.deepEqual(names(page), ["保存済み"]);
});

test("復元データが見つかると「編集を復元」へフォーカスを移し、Esc ではデータもダイアログも消さない", async () => {
  let finish: (data: string | null) => void = () => {};
  const data = draft("編集中");
  const recovery = recoveryData(data);
  const page = await openEditorPage({}, { ...recovery.access, read: () => new Promise((resolve) => { finish = resolve; }) });
  await page.act(() => finish(data));
  assert.equal(document.activeElement?.textContent, "編集を復元");
  const [dialog] = page.all((element) => element.props.role === "dialog");
  await page.act(() => dialog.props.onKeyDown(fakeEvent(dialog, { key: "Escape" })));
  assert.deepEqual(texts(page, "dialog-title"), ["未保存の編集が見つかりました"]);
  assert.equal(recovery.data, data);
});
