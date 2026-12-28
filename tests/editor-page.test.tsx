import assert from "node:assert/strict";
import { test } from "vitest";

import { openEditorPage } from "./support/editorPage.tsx";
import { serializeDocument } from "../src/persistence/format.ts";
import { component, document as designDocument, frame, success } from "./support/factories.ts";

type Page = Awaited<ReturnType<typeof openEditorPage>>;

const contents = (name: string) => success(serializeDocument(designDocument(frame({ id: "screen", name }))));
const names = (page: Page) => page.props.LayersPanel.nodes.map((node: { name: string }) => node.name);
const click = (page: Page, text: string) => page.act(() => page.button(text).props.onClick());
const toggleTimeline = (page: Page) => page.act(() => page.props.FloatingTools.onToggleTimeline());

/** 文書を開いて名前を変え、未保存の変更がある画面。 */
async function unsavedPage() {
  const page = await openEditorPage({ "/designs/a.nodi": contents("文書A"), "/designs/b.nodi": contents("文書B") });
  await page.open("/designs/a.nodi");
  await page.act(() => page.props.LayersPanel.onSelect("screen"));
  await page.act(() => page.props.Inspector.onRename("編集後"));
  assert.deepEqual(names(page), ["編集後"]);
  return page;
}
const dialogText = (page: Page) => page.all((element) => /^dialog-(title|path)$/.test(element.props.className)).map((element) => element.textContent);

test("左パネル・キャンバスの列・右パネルを並べ、チップと作成ツールはキャンバスの舞台に、タイムラインはその下に置く", async () => {
  const page = await openEditorPage();
  assert.deepEqual(page.regionsIn("workspace"), ["LayersPanel", "Canvas", "FileChip", "ActionChip", "FloatingTools", "Inspector"]);
  await toggleTimeline(page);
  assert.deepEqual(page.regionsIn("canvas-stage"), ["Canvas", "FileChip", "ActionChip", "FloatingTools"]);
  assert.deepEqual(page.regionsIn("editor-center"), ["Canvas", "FileChip", "ActionChip", "FloatingTools", "Timeline"]);
});

test("パネルとタイムラインを開閉しても、キャンバスは作り直さない", async () => {
  const page = await openEditorPage();
  const canvas = page.region("Canvas");
  await page.act(() => page.props.FileChip.onToggleLeftPanel());
  await page.act(() => page.props.ActionChip.onToggleRightPanel());
  await toggleTimeline(page);
  assert.deepEqual(page.regionsIn("workspace"), ["Canvas", "FileChip", "ActionChip", "FloatingTools", "Timeline"]);
  assert.ok(page.region("Canvas") === canvas);
});

test("左パネルの上部でレイヤーとアセットを切り換え、パレットはアセットに渡す", async () => {
  const page = await openEditorPage();
  assert.equal(page.has("左パネル"), true);
  assert.deepEqual(page.regionsIn("left-panels"), ["LayersPanel"]);
  await click(page, "アセット");
  assert.deepEqual(page.regionsIn("left-panels"), ["AssetsPanel"]);
  await page.act(() => page.props.AssetsPanel.colors.onCreate());
  assert.equal(page.props.AssetsPanel.colors.palette.length, 1);
  await click(page, "レイヤー");
  assert.deepEqual(page.regionsIn("left-panels"), ["LayersPanel"]);
});

test("プロパティのアニメーションの行を押すとタイムラインで開き、＋で足したアニメーションもタイムラインで開く", async () => {
  const page = await openEditorPage({ "/designs/a.nodi": contents("文書A") });
  await page.open("/designs/a.nodi");
  await page.act(() => page.props.LayersPanel.onSelect("screen"));
  await page.act(() => page.props.Inspector.onAddAnimation());
  assert.ok(page.region("Timeline"));
  const [first] = page.props.Timeline.node.animations;
  assert.equal(page.props.Timeline.activeAnimationId, first.id);
  await page.act(() => page.props.Inspector.onAddAnimation());
  assert.ok(page.region("Timeline"), "開いているタイムラインは閉じない");
  assert.equal(page.props.Timeline.activeAnimationId, page.props.Timeline.node.animations[1].id);
  await toggleTimeline(page);
  assert.equal(page.region("Timeline"), undefined);
  await page.act(() => page.props.Inspector.onOpenAnimation(first.id));
  assert.ok(page.region("Timeline"));
  assert.equal(page.props.Timeline.activeAnimationId, first.id);
});

test("エラーはキャンバスの舞台の中に出し、閉じると消える", async () => {
  const page = await openEditorPage();
  await page.act(() => page.props.Canvas.onImageError("cover"));
  const [stage] = page.all((element) => element.props.className === "canvas-stage");
  assert.equal(stage.querySelector(".error-toast-message")?.textContent, "画像を表示できません: cover");
  await page.act(() => page.get("閉じる").props.onClick());
  assert.equal(stage.querySelector(".error-toast"), null);
});

test("未保存のまま別の文書を開くと確認を出し、取り消すと編集を残し、破棄を選ぶと開く", async () => {
  const page = await unsavedPage();
  await page.open("/designs/b.nodi");
  assert.deepEqual(dialogText(page), ["未保存の変更があります"]);
  await click(page, "キャンセル");
  assert.deepEqual(dialogText(page), []);
  assert.deepEqual(names(page), ["編集後"]);
  await page.open("/designs/b.nodi");
  await click(page, "破棄して開く");
  assert.deepEqual(names(page), ["文書B"]);
});

test("未保存のまま外部で更新されると、ファイルの場所を示して確認し、選んだほうの内容にする", async () => {
  const page = await unsavedPage();
  await page.changeOutside("/designs/a.nodi", contents("外部1"));
  assert.deepEqual(dialogText(page), ["ファイルが外部で更新されました", "/designs/a.nodi"]);
  await click(page, "今の内容を残す");
  assert.deepEqual(names(page), ["編集後"]);
  await page.changeOutside("/designs/a.nodi", contents("外部2"));
  await click(page, "再読み込み");
  assert.deepEqual(names(page), ["外部2"]);
});

test("アセットで組み合わせを選ぶと要素の選択を外してその差分を開き、要素を選ぶと閉じて、選択を外しても開き直さない", async () => {
  const button = component({ id: "button", node: frame({ id: "root" }), properties: [{ name: "tone", values: ["Light"] }], variants: [{ values: { tone: "Light" }, overrides: {} }] });
  const page = await openEditorPage({ "/designs/a.nodi": success(serializeDocument({ ...designDocument(frame({ id: "screen" })), components: [button] })) });
  await page.open("/designs/a.nodi");
  await page.act(() => page.props.LayersPanel.onSelect("screen"));
  await click(page, "アセット");
  await page.act(() => page.props.AssetsPanel.components.onSelectVariant("button", { tone: "Light" }));
  assert.equal(page.props.Canvas.selectedId, null);
  assert.deepEqual(page.props.Inspector.editingVariant?.variant.values, { tone: "Light" });
  await click(page, "レイヤー");
  await page.act(() => page.props.LayersPanel.onSelect("screen"));
  assert.equal(page.props.Inspector.editingVariant, undefined);
  await page.act(() => page.props.LayersPanel.onSelect("screen", true));
  assert.equal(page.props.Canvas.selectedId, null);
  assert.equal(page.props.Inspector.editingVariant, undefined);
});

test("使ったアイコンは、続けて選んでも新しい順に残る", async () => {
  const page = await openEditorPage();
  await page.act(() => { page.props.Inspector.onUseIcon("house"); page.props.Inspector.onUseIcon("bell"); });
  assert.deepEqual(page.props.FloatingTools.recentIcons, ["bell", "house"]);
});
