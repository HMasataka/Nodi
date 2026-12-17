import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vitest";

import type { DocumentNode } from "../src/document/types.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const screenIds = ["screen_panels_open", "screen_panels_closed", "screen_timeline_open", "screen_file_menu", "screen_assets", "screen_dialog", "screen_toast", "screen_preview"];

async function load() {
  const result = parseDocument(await readFile(new URL("../designs/nodi.nodi", import.meta.url), "utf8"));
  if (result.type === "Failure") assert.fail(String(result.error));
  return result.value;
}

test("デザイン文書の共通定義・参照・上書きを保存して再読込できる", async () => {
  const document = await load();
  const saved = serializeDocument(document);
  if (saved.type === "Failure") assert.fail(String(saved.error));
  assert.deepEqual(parseDocument(saved.value), { type: "Success", value: document });
  assert.deepEqual(document.spacing.map(({ value }) => value), [0, 4, 8, 12, 16, 20, 24, 32]);
  const usages = new Map<string, number>();
  function visit(node: DocumentNode) {
    if (node.type === "instance") usages.set(node.componentRef, (usages.get(node.componentRef) ?? 0) + 1);
    if (node.type === "frame") {
      assert.ok(node.paddingRef && node.gapRef, `${node.name}: 共通余白を参照していません`);
      node.children.forEach(visit);
    }
  }
  document.children.forEach(visit);
  document.components.forEach(({ node }) => visit(node));
  for (const ref of ["fileChip_false_false", "actionChip", "floatingTools_false", "animationRow", "artboard", "projectCard", "colorRow_false", "spacingRow"])
    assert.ok((usages.get(ref) ?? 0) >= 2, `${ref} が共通化されていません`);
});

test("メイン画面の案だけを並べ、プレビュー以外はすべて同じ選択状態を示す", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  assert.deepEqual(document.children.map(({ id }) => id), [...screenIds, "screen_note", "screen_hidden", "screen_themes", "screen_variables", "screen_override", "screen_slot", "screen_icon", "screen_fonts", "screen_variants", "screen_variant_edit", "sheet_inspector", "sheet_dialogs", "sheet_canvas", "sheet_controls"]);
  for (const screen of document.children.filter(({ id }) => screenIds.includes(id))) {
    assert.equal(screen.type, "frame");
    if (screen.id === "screen_preview") continue;
    if (screen.type !== "frame") continue;
    assert.equal(screen.width, 1440);
    assert.equal(screen.height, 960);
    const artboard = screen.children.find((child) => child.type === "frame" && child.name === "Canvas / Selected work");
    const outline = screen.children.find(({ name }) => name === "Selection outline");
    assert.ok(artboard && outline, `${screen.name}: アートボードか選択枠がありません`);
    assert.deepEqual([outline.x - artboard.x, outline.y - artboard.y, outline.width, outline.height], [32, 104, 300, 308], `${screen.name}: 選択枠がカードと一致しません`);
  }
});

test("ファイルと操作のチップは、パネルの開閉に合わせてキャンバスの上端の角に付く", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  for (const [id, canvasLeft, canvasRight] of [["screen_panels_open", 240, 1160], ["screen_panels_closed", 0, 1440]] as const) {
    const screen = document.children.find((child) => child.id === id);
    if (screen?.type !== "frame") assert.fail(`${id} がありません`);
    const file = screen.children.find(({ name }) => name === "Canvas overlay / File")!;
    const actions = screen.children.find(({ name }) => name === "Canvas overlay / Actions")!;
    assert.deepEqual([file.x - canvasLeft, file.y], [12, 12], `${id}: ファイルのチップ`);
    assert.deepEqual([canvasRight - actions.x - actions.width, actions.y], [12, 12], `${id}: 操作のチップ`);
  }
});

test("ファイルメニューはファイルのチップの直下に開き、チップは未保存の印を持つ", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const screen = document.children.find((child) => child.id === "screen_file_menu");
  if (screen?.type !== "frame") assert.fail("screen_file_menu がありません");
  const chip = screen.children.find(({ name }) => name === "Canvas overlay / File")!;
  const menu = screen.children.find(({ name }) => name === "Canvas overlay / File menu")!;
  assert.deepEqual([menu.x, menu.y], [chip.x, chip.y + chip.height + 8]);
  const unsaved: string[] = [];
  const visit = (node: DocumentNode) => { if (node.name === "Unsaved") unsaved.push(node.id); if (node.type === "frame") node.children.forEach(visit); };
  visit(chip);
  assert.equal(unsaved.length, 1);
});

test("アセットはコンポーネント・色・余白の順に並べ、行の「⋯」メニューはパネルの右隣に行の上端をそろえて開く", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const screen = document.children.find((child) => child.id === "screen_assets");
  if (screen?.type !== "frame") assert.fail("screen_assets がありません");
  const panel = screen.children.find(({ name }) => name === "Shell / Assets panel");
  if (panel?.type !== "frame") assert.fail("アセットのパネルがありません");
  assert.deepEqual([panel.x, panel.y, panel.width, panel.height], [0, 0, 240, 960]);
  assert.deepEqual(panel.children.filter(({ name }) => name !== "Divider").slice(1).map(({ name }) => name), ["コンポーネント", "色", "余白"]);
  const find = (node: DocumentNode, name: string, x = 0, y = 0): { x: number; y: number; node: DocumentNode } | null => {
    const position = { x: x + node.x, y: y + node.y, node };
    if (node.name === name) return position;
    if (node.type !== "frame") return null;
    for (const child of node.children) { const found = find(child, name, position.x, position.y); if (found) return found; }
    return null;
  };
  const highlighted = find(panel, "Assets / Component row / Highlighted");
  if (highlighted?.node.type !== "frame") assert.fail("強調した行がありません");
  const menu = screen.children.find(({ name }) => name === "Assets / Component menu")!;
  assert.deepEqual([menu.x, menu.y], [panel.x + panel.width + 4, highlighted.y]);
});

test("ダイアログは幕の上で画面の中央に開き、主となる操作を右端に置く", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const screen = document.children.find((child) => child.id === "screen_dialog");
  if (screen?.type !== "frame") assert.fail("screen_dialog がありません");
  const [scrim, dialog] = screen.children.slice(-2);
  assert.deepEqual([scrim.name, scrim.x, scrim.y, scrim.width, scrim.height], ["Scrim", 0, 0, 1440, 960]);
  assert.ok(dialog.name.startsWith("Dialog /"));
  assert.deepEqual([dialog.x, dialog.y], [(1440 - dialog.width) / 2, (960 - dialog.height) / 2]);
  const sheet = document.children.find((child) => child.id === "sheet_dialogs");
  if (sheet?.type !== "frame") assert.fail("sheet_dialogs がありません");
  const dialogs = sheet.children.filter(({ name }) => name.startsWith("Dialog /"));
  assert.equal(dialogs.length, 4);
  for (const node of dialogs) {
    if (node.type !== "frame") assert.fail(node.name);
    const actions = node.children.at(-1);
    if (actions?.type !== "frame") assert.fail(`${node.name}: 操作の行がありません`);
    assert.equal(actions.children.at(-1)?.name, "Control / Button / Primary", node.name);
    assert.equal(actions.children.filter(({ name }) => name === "Control / Button / Primary").length, 1, node.name);
  }
});

test("エラーのトーストはキャンバスの右下の角に付き、作成ツールと重ならない", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const screen = document.children.find((child) => child.id === "screen_toast");
  if (screen?.type !== "frame") assert.fail("screen_toast がありません");
  const toast = screen.children.find(({ name }) => name === "Canvas overlay / Toast")!;
  const tools = screen.children.find(({ name }) => name === "Canvas overlay / Tools")!;
  assert.deepEqual([1160 - toast.x - toast.width, 960 - toast.y - toast.height], [12, 12]);
  assert.ok(tools.x + tools.width <= toast.x || toast.y + toast.height <= tools.y, "作成ツールと重なっています");
});

test("プレビューは幅の切り換えをキャンバスの上中央に浮かべ、選択中のフレームをその幅で中央に描く", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const screen = document.children.find((child) => child.id === "screen_preview");
  if (screen?.type !== "frame") assert.fail("screen_preview がありません");
  const bar = screen.children.find(({ name }) => name === "Canvas overlay / Preview widths")!;
  const frame = screen.children.find(({ name }) => name === "Canvas / Selected work at 390")!;
  assert.deepEqual([bar.x, bar.y], [(1440 - bar.width) / 2, 12]);
  assert.deepEqual([frame.width, frame.x], [390, (1440 - 390) / 2]);
  assert.ok(!screen.children.some(({ name }) => name === "Canvas overlay / Tools" || name === "Selection outline"), "プレビュー中に編集の表示が残っています");
});

test("キャンバスの上の表示は、つまみ・点・ガイドの大きさと色を場面によらずそろえる", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const sheet = document.children.find((child) => child.id === "sheet_canvas");
  if (sheet?.type !== "frame") assert.fail("sheet_canvas がありません");
  const tiles = sheet.children.filter((child) => child.type === "frame").map(({ name }) => name);
  assert.deepEqual(tiles, ["範囲選択", "Shift で加算選択", "スナップと整列ガイド", "楕円を描いている途中", "ペンで描いている途中", "パスの点の編集", "マスク", "画像"]);
  const nodes: DocumentNode[] = [];
  const visit = (node: DocumentNode) => { nodes.push(node); if (node.type === "frame") node.children.forEach(visit); };
  visit(sheet);
  for (const screen of document.children.filter(({ id }) => screenIds.includes(id))) visit(screen);
  const strokeTone = (node: DocumentNode) => "style" in node && node.style && "stroke" in node.style ? node.style.stroke?.color : undefined;
  for (const node of nodes) {
    if (node.name === "Handle" || node.name.startsWith("Anchor")) {
      assert.deepEqual([node.width, node.height], [8, 8], node.name);
      assert.deepEqual(strokeTone(node), { type: "palette", id: "primary_500" }, node.name);
    }
    if (node.name === "Selection outline" || node.name === "Guide") assert.deepEqual(strokeTone(node), { type: "palette", id: "primary_500" }, node.name);
  }
  assert.ok(nodes.some(({ name }) => name === "Guide") && nodes.some(({ name }) => name === "Anchor / Selected"));
});

test("値を動かす入力は、スライダーとグラデーションの色の位置を同じ形で示す", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const sheet = document.children.find((child) => child.id === "sheet_controls");
  if (sheet?.type !== "frame") assert.fail("sheet_controls がありません");
  const nodes: DocumentNode[] = [];
  const visit = (node: DocumentNode) => { nodes.push(node); if (node.type === "frame") node.children.forEach(visit); };
  visit(sheet);
  const sliders = nodes.filter(({ name }) => name === "Slider");
  assert.equal(sliders.length, 6, "色調整の6行");
  for (const slider of sliders) {
    if (slider.type !== "frame") assert.fail("Slider");
    const track = slider.children.find(({ name }) => name === "Track");
    if (track?.type !== "frame") assert.fail("Track");
    const knob = track.children.find(({ name }) => name === "Knob")!;
    assert.deepEqual([knob.width, knob.height], [12, 12]);
  }
  const bars = nodes.filter(({ name }) => name === "Gradient stops");
  assert.equal(bars.length, 2);
  for (const bar of bars) {
    if (bar.type !== "frame") assert.fail("Gradient stops");
    assert.equal(bar.children.filter(({ name }) => name === "Stop / Selected").length, 1);
  }
  assert.ok(nodes.some(({ name }) => name === "Scroll progress"), "スクロールの進み具合がありません");
});

test("配色は白・灰色・紫の段だけを使い、紫を選択と主となる操作に載せる", async () => {
  const document = await load();
  assert.deepEqual(document.palette.map(({ id }) => id.replace(/_\d+$/, "")), ["white", ...Array(10).fill("neutral"), ...Array(10).fill("primary")]);
  const refs = new Set<string>();
  JSON.stringify(document, (_, value) => { if (value && typeof value === "object" && value.type === "palette") refs.add(value.id); return value; });
  const ids = new Set(document.palette.map(({ id }) => id));
  assert.deepEqual([...refs].filter((ref) => !ids.has(ref)), [], "パレットにない色を参照しています");
  const resolved = resolveDocumentLayout(resolveDocumentInstances(document));
  const screen = resolved.children.find((child) => child.id === "screen_panels_open");
  if (screen?.type !== "frame") assert.fail("screen_panels_open がありません");
  const outline = screen.children.find(({ name }) => name === "Selection outline");
  assert.ok(outline && "style" in outline && outline.style && "stroke" in outline.style);
  assert.deepEqual(outline.style.stroke?.color, { type: "palette", id: "primary_500" });
});

test("タイムラインはパネルの間のキャンバス下端を占め、作成ツールはその上に付く", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const screen = document.children.find((child) => child.id === "screen_timeline_open");
  if (screen?.type !== "frame") assert.fail("screen_timeline_open がありません");
  const timeline = screen.children.find(({ name }) => name === "Timeline / Fade in")!;
  const tools = screen.children.find(({ name }) => name === "Canvas overlay / Tools")!;
  assert.deepEqual([timeline.x, timeline.x + timeline.width, timeline.y + timeline.height], [240, 1160, 960]);
  assert.equal(timeline.y - (tools.y + tools.height), 12);
});

test("プロパティは要素の種類によらず共通の節を同じ順で並べる", async () => {
  const document = await load();
  const kinds = ["frame", "text", "image", "rectangle", "path", "instance"];
  for (const kind of kinds) {
    const definition = document.components.find(({ id }) => id === `inspector_${kind}`);
    if (definition?.node.type !== "frame") assert.fail(`inspector_${kind} がありません`);
    const sections = definition.node.children.filter(({ name }) => name !== "Divider").map(({ name }) => name);
    assert.deepEqual([sections[0], sections[1]], ["Selection", "位置とサイズ"], kind);
    assert.deepEqual(sections.slice(-2), ["効果", "アニメーション"], kind);
  }
  const panel = document.components.find(({ id }) => id === "inspectorPanel")?.node;
  assert.ok(panel?.type === "frame" && panel.children.some((node) => node.type === "instance" && node.componentRef === "inspector_frame"));
});

test("インスタンスと共通余白を解決した全画面で子要素が領域内に収まる", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  function visit(node: DocumentNode) {
    assert.notEqual(node.type, "instance", `${node.name}: 未解決の参照`);
    if (node.type !== "frame") return;
    for (const child of node.children) {
      assert.ok(child.x >= -0.01 && child.y >= -0.01 && child.x + child.width <= node.width + 0.01 && child.y + child.height <= node.height + 0.01,
        `${node.name} (${node.width}×${node.height}) から ${child.name} (${child.x},${child.y},${child.width},${child.height}) がはみ出しました`);
      visit(child);
    }
  }
  document.children.forEach(visit);
});

test("メモはアートボードの外に置いて選び、作成ツール・レイヤー・プロパティがメモに対応する", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const screen = document.children.find((child) => child.id === "screen_note");
  if (screen?.type !== "frame") assert.fail("screen_note がありません");
  const artboard = screen.children.find(({ name }) => name === "Canvas / Selected work")!;
  const note = screen.children.find(({ name }) => name === "Canvas / Note")!;
  const outline = screen.children.find(({ name }) => name === "Selection outline")!;
  const overlaps = (a: DocumentNode, b: DocumentNode) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  assert.ok(!overlaps(note, artboard), "メモがアートボードに重なっています");
  assert.deepEqual([outline.x, outline.y, outline.width, outline.height], [note.x, note.y, note.width, note.height]);
  const tools = screen.children.find(({ name }) => name === "Canvas overlay / Tools")!;
  assert.ok(!overlaps(note, tools), "メモが作成ツールに重なっています");
  const names: string[] = [];
  const contents: string[] = [];
  const visit = (node: DocumentNode) => {
    names.push(node.name);
    if (node.type === "text") contents.push(node.content);
    if (node.type === "frame") node.children.forEach(visit);
  };
  visit(screen);
  assert.ok(names.includes("Control / Icon button / note"), "作成ツールにメモがありません");
  assert.ok(names.includes("Navigation / Layer row / Selected"), "レイヤーでメモを選んでいません");
  assert.ok(contents.includes("PNG 書き出しに含める"), "書き出しの扱いを選べません");
  const inspector = (await load()).components.find(({ id }) => id === "inspector_note");
  if (inspector?.node.type !== "frame") assert.fail("inspector_note がありません");
  assert.deepEqual(inspector.node.children.filter(({ name }) => name !== "Divider").map(({ name }) => name), ["Selection", "位置とサイズ", "メモ"]);
});

test("隠した要素は、レイヤーで薄くして斜線の目を出し、選ぶとつまみのない薄い枠と「非表示」の札を出す", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const screen = document.children.find((child) => child.id === "screen_hidden");
  if (screen?.type !== "frame") assert.fail("screen_hidden がありません");
  const names: string[] = [];
  const contents: string[] = [];
  const visit = (node: DocumentNode) => {
    names.push(node.name);
    if (node.type === "text") contents.push(node.content);
    if (node.type === "frame") node.children.forEach(visit);
  };
  visit(screen);
  assert.ok(names.includes("Navigation / Layer row / Selected / Hidden") && names.includes("Navigation / Layer row / Hidden"));
  assert.ok(names.includes("Icon / eyeOff"), "隠した行に斜線の目がありません");
  const outline = screen.children.find(({ name }) => name === "Selection outline")!;
  assert.ok(outline.opacity < 1, "隠した要素の選択枠を薄くしていません");
  assert.ok(!screen.children.some(({ name }) => name === "Handle"), "隠した要素につまみを出しています");
  const chip = screen.children.find(({ name }) => name === "Canvas / Size label")!;
  assert.deepEqual([chip.y, Math.round(chip.x + chip.width / 2)], [outline.y + outline.height + 8, Math.round(outline.x + outline.width / 2)]);
  assert.ok(contents.includes("非表示") && contents.includes("表示する") && contents.includes("⇧⌘H"));
  const menu = screen.children.find(({ name }) => name === "Inspector / More menu")!;
  assert.deepEqual([menu.x + menu.width, menu.y], [1440 - 16, 16 + 32 + 8]);

  const instanceInspector = (await load()).components.find(({ id }) => id === "inspector_instance");
  if (instanceInspector?.node.type !== "frame") assert.fail("inspector_instance がありません");
  const section = instanceInspector.node.children.find(({ name }) => name === "要素の表示");
  if (section?.type !== "frame") assert.fail("要素の表示の節がありません");
  assert.equal(section.children.filter(({ name }) => name === "Inspector / Visibility row").length, 4);
});

test("テーマを持つ文書では、アセットにテーマの節と色のテーマごとの見本を並べ、フレームのテーマを札とプロパティで示す", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const screen = document.children.find((child) => child.id === "screen_themes");
  if (screen?.type !== "frame") assert.fail("screen_themes がありません");
  const panel = screen.children.find(({ name }) => name === "Shell / Assets panel");
  if (panel?.type !== "frame") assert.fail("アセットのパネルがありません");
  assert.deepEqual(panel.children.filter(({ name }) => name !== "Divider").slice(1).map(({ name }) => name), ["コンポーネント", "テーマ", "色", "余白"]);
  const colors = panel.children.find(({ name }) => name === "色");
  if (colors?.type !== "frame") assert.fail("色の節がありません");
  const rows = colors.children.filter(({ name }) => name.startsWith("Assets / Color row"));
  assert.equal(rows.length, 6);
  for (const row of rows) {
    if (row.type !== "frame") assert.fail(row.name);
    const swatches = row.children.find(({ name }) => name === "Swatches");
    assert.ok(swatches?.type === "frame" && swatches.children.length === 2, "テーマごとの見本がありません");
  }
  const label = screen.children.find((child) => child.type === "text" && child.content === "Desktop / Selected work")!;
  const tag = screen.children.find(({ name }) => name === "Canvas / Theme tag")!;
  assert.equal(tag.x, label.x + label.width + 4);
  assert.ok(Math.abs((tag.y + tag.height / 2) - (label.y + label.height / 2)) <= 1, "札が名前と同じ行にありません");

  const inspector = (await load()).components.find(({ id }) => id === "inspector_frame_theme");
  if (inspector?.node.type !== "frame") assert.fail("inspector_frame_theme がありません");
  const sections = inspector.node.children.filter(({ name }) => name !== "Divider").map(({ name }) => name);
  assert.deepEqual(sections.slice(0, 5), ["Selection", "位置とサイズ", "自動レイアウト", "テーマ", "塗り"]);
});

test("数値とフォントの変数は余白と別の節に並べ、参照している欄は値の代わりに変数の札を出す", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const screen = document.children.find((child) => child.id === "screen_variables");
  if (screen?.type !== "frame") assert.fail("screen_variables がありません");
  const panel = screen.children.find(({ name }) => name === "Shell / Assets panel");
  if (panel?.type !== "frame") assert.fail("アセットのパネルがありません");
  assert.deepEqual(panel.children.filter(({ name }) => name !== "Divider").slice(1).map(({ name }) => name), ["コンポーネント", "テーマ", "色", "余白", "数値", "フォント"]);
  const fields: DocumentNode[] = [];
  const visit = (node: DocumentNode) => { if (node.name === "Control / Field / Variable") fields.push(node); if (node.type === "frame") node.children.forEach(visit); };
  visit(screen);
  assert.equal(fields.length, 2, "角丸と線の太さが変数を参照していません");
  for (const field of fields) {
    if (field.type !== "frame") assert.fail(field.name);
    const chip = field.children.find(({ name }) => name === "Variable");
    assert.ok(chip?.type === "frame" && chip.children.some(({ name }) => name === "Icon / variable"), "変数の札にアイコンがありません");
  }
  const menus = (await load()).components.filter(({ name }) => name === "Inspector / Variable menu");
  assert.equal(menus.length, 2);
});

test("インスタンスの上書きはふだんのプロパティを上書きの状態で開いて編集し、上書きした属性だけを濃くして属性ごとに戻せる", async () => {
  const raw = await load();
  const nodesOf = (root: DocumentNode) => { const out: DocumentNode[] = []; const visit = (node: DocumentNode) => { out.push(node); if (node.type === "frame") node.children.forEach(visit); }; visit(root); return out; };
  const definition = (id: string) => {
    const node = raw.components.find((item) => item.id === id)?.node;
    if (node?.type !== "frame") assert.fail(`${id} がありません`);
    return node;
  };
  const sections = (node: DocumentNode & { type: "frame" }) => node.children.filter(({ name }) => name !== "Divider").map(({ name }) => name);
  // 見出しより下は、ふだんのプロパティと同じ節の並びにする。
  const titleEditor = definition("inspector_override_title");
  assert.deepEqual(sections(titleEditor), ["Override heading", ...sections(definition("inspector_text")).slice(1)]);
  assert.deepEqual(sections(definition("inspector_override_icon")), ["Override heading", ...sections(definition("inspector_icon")).slice(1)]);
  // 上書きできないマスクの節は出さない。
  const rectangleEditor = definition("inspector_override_rectangle");
  assert.deepEqual(sections(rectangleEditor), ["Override heading", ...sections(definition("inspector_rectangle")).slice(1).filter((name) => name !== "マスク")]);

  const heading = titleEditor.children[0];
  assert.ok(heading.type === "frame" && nodesOf(heading).some(({ name }) => name === "Control / Icon button / reset"), "見出しにすべて戻すがありません");
  const titleNodes = nodesOf(titleEditor);
  const overriddenRows = titleNodes.filter(({ name }) => name === "Overridden");
  assert.equal(overriddenRows.length, 3, "文言・サイズの変数の参照・文字色だけを上書きしている");
  for (const row of overriddenRows) assert.ok(row.type === "frame" && row.children.at(-1)?.name === "Control / Icon button / reset", "上書きした属性の右に戻すがない");
  assert.ok(overriddenRows.some((row) => row.type === "frame" && row.children[0]?.type === "instance" && row.children[0].componentRef.startsWith("boundField_")), "変数の参照の上書きがありません");
  const muted = titleNodes.filter((node) => node.type === "instance" && Object.values(node.overrides).some((override) => (override.style as { color?: unknown } | undefined)?.color !== undefined));
  assert.ok(muted.length >= 10, "上書きしていない属性を薄く出していない");
  // 影の並びは丸ごと上書きするので、節の見出しで戻す。
  const effects = rectangleEditor.children.find(({ name }) => name === "効果");
  assert.ok(effects?.type === "frame" && effects.children[0]?.type === "instance" && effects.children[0].componentRef === "sectionHeader_reset_248", "効果の節の見出しに戻すがありません");
  assert.ok(!raw.components.some((item) => item.node.name === "Override editor"), "種類ごとの専用の上書きの画面が残っています");

  const document = resolveDocumentLayout(resolveDocumentInstances(raw));
  const screen = document.children.find((child) => child.id === "screen_override");
  if (screen?.type !== "frame") assert.fail("screen_override がありません");
  const artboard = screen.children.find(({ name }) => name === "Canvas / Selected work")!;
  const outline = screen.children.find(({ name }) => name === "Selection outline")!;
  assert.deepEqual([outline.x - artboard.x, outline.y - artboard.y, outline.width, outline.height], [388, 320, 252, 32], "2枚目のカードの Title を選んでいない");

  const instanceInspector = raw.components.find(({ id }) => id === "inspector_instance")?.node;
  if (instanceInspector?.type !== "frame") assert.fail("inspector_instance がありません");
  const section = instanceInspector.children.find(({ name }) => name === "上書き");
  assert.ok(section?.type === "frame" && section.children.filter(({ name }) => name === "Inspector / Override row").length === 3);
});

test("インスタンスの slot は、レイヤーでインスタンスの下に出して差し替えた中身を並べ、プロパティの節で戻せる。定義の印はアセットで付ける", async () => {
  const raw = await load();
  const document = resolveDocumentLayout(resolveDocumentInstances(raw));
  const screen = document.children.find((child) => child.id === "screen_slot");
  if (screen?.type !== "frame") assert.fail("screen_slot がありません");
  const names: string[] = [];
  const contents: string[] = [];
  const visit = (node: DocumentNode) => { names.push(node.name); if (node.type === "text") contents.push(node.content); if (node.type === "frame") node.children.forEach(visit); };
  visit(screen);
  assert.ok(names.includes("Icon / slot"), "レイヤーに slot の行がありません");
  const body = contents.indexOf("Body");
  assert.ok(body >= 0 && contents.indexOf("Tag / Brand") > body && contents.indexOf("Tag / Print") > body, "差し替えた中身を slot の行の下に並べていません");
  const slotOutline = screen.children.find(({ name }) => name === "Slot outline")!;
  assert.ok(slotOutline.opacity < 1, "slot の範囲を薄い枠で示していません");
  const card = raw.components.find(({ id }) => id === "projectCardSlot")?.node;
  assert.ok(card?.type === "frame" && card.children.some((child) => child.type === "frame" && child.slot), "定義の Body が slot ではありません");

  const inspector = raw.components.find(({ id }) => id === "inspector_instance_slot")?.node;
  if (inspector?.type !== "frame") assert.fail("inspector_instance_slot がありません");
  const section = inspector.children.find(({ name }) => name === "slot");
  assert.ok(section?.type === "frame" && section.children.some(({ name }) => name === "Inspector / Slot row"));
  const assets = raw.components.find(({ id }) => id === "assetsComponentSlots")?.node;
  assert.ok(assets?.type === "frame" && assets.children.filter(({ name }) => name === "Assets / Definition frame row").length === 2);
});

test("アイコンは作成ツールから選択肢を開いて置き、プロパティと上書きではアイコンの欄から差し替える", async () => {
  const raw = await load();
  const document = resolveDocumentLayout(resolveDocumentInstances(raw));
  const screen = document.children.find((child) => child.id === "screen_icon");
  if (screen?.type !== "frame") assert.fail("screen_icon がありません");
  const tools = screen.children.find(({ name }) => name === "Canvas overlay / Tools")!;
  const picker = screen.children.find(({ name }) => name === "Canvas overlay / Icon picker")!;
  assert.deepEqual([picker.x, picker.y + picker.height + 8], [tools.x, tools.y], "選択肢は作成ツールの左端にそろえて 8px 上に開く");
  const nodes: DocumentNode[] = [];
  const visit = (node: DocumentNode) => { nodes.push(node); if (node.type === "frame") node.children.forEach(visit); };
  visit(picker);
  assert.ok(nodes.filter(({ type }) => type === "icon").length >= 32, "選択肢にアイコン集のアイコンを並べていません");
  for (const row of nodes.filter(({ name }) => name === "Icon row")) assert.ok(row.type === "frame" && row.children.length <= 8, "1行は8個まで");
  visit(tools);
  assert.ok(nodes.some(({ name }) => name === "Control / Icon button / star"), "作成ツールにアイコンがありません");

  const inspector = raw.components.find(({ id }) => id === "inspector_icon")?.node;
  if (inspector?.type !== "frame") assert.fail("inspector_icon がありません");
  assert.deepEqual(inspector.children.filter(({ name }) => name !== "Divider").map(({ name }) => name).slice(0, 4), ["Selection", "位置とサイズ", "アイコン", "色"]);
  const override = raw.components.find(({ id }) => id === "inspector_override_icon")?.node;
  assert.ok(override?.type === "frame" && override.children.some(({ name }) => name === "アイコン"), "上書きの状態にアイコンの節がありません");
});

test("フォントファイルはアセットでファミリごとにまとめ、書体は検索付きの選択肢から選ぶ", async () => {
  const raw = await load();
  const document = resolveDocumentLayout(resolveDocumentInstances(raw));
  const screen = document.children.find((child) => child.id === "screen_fonts");
  if (screen?.type !== "frame") assert.fail("screen_fonts がありません");
  const panel = screen.children.find(({ name }) => name === "Shell / Assets panel");
  if (panel?.type !== "frame") assert.fail("アセットのパネルがありません");
  assert.deepEqual(panel.children.filter(({ name }) => name !== "Divider").slice(1).map(({ name }) => name).slice(-2), ["フォント", "フォントファイル"]);
  const files = panel.children.find(({ name }) => name === "フォントファイル");
  if (files?.type !== "frame") assert.fail("フォントファイルの節がありません");
  const rows = files.children.map(({ name }) => name);
  assert.equal(rows.filter((name) => name === "Assets / Font family row").length, 3);
  assert.ok(rows.includes("Assets / Font file row / Selected"));
  const contents: string[] = [];
  const visit = (node: DocumentNode, out: DocumentNode[] = []) => { out.push(node); if (node.type === "text") contents.push(node.content); if (node.type === "frame") node.children.forEach((child) => visit(child, out)); return out; };
  visit(files);
  assert.ok(contents.includes("読み込み失敗"), "読み込めなかったファイルの札がありません");

  const picker = screen.children.find(({ name }) => name === "Inspector / Font picker")!;
  assert.equal(picker.x + picker.width, 1160 - 8, "書体の選択肢はプロパティの左隣に開く");
  const inspector = screen.children.find(({ name }) => name === "Shell / Inspector panel")!;
  const fields = visit(inspector).map((node) => ({ node, y: 0 }));
  const findY = (node: DocumentNode, name: string, offset: number): number | null => {
    if (node.type === "text" && node.content === name) return offset;
    if (node.type !== "frame") return null;
    for (const child of node.children) { const found = findY(child, name, offset + child.y); if (found !== null) return found; }
    return null;
  };
  assert.ok(fields.length > 0);
  const familyLabelY = findY(inspector, "書体", inspector.y);
  assert.ok(familyLabelY !== null && Math.abs(familyLabelY - 4 - picker.y) <= 4, `書体の欄の上端にそろっていません（${familyLabelY} と ${picker.y}）`);
  const open = visit(inspector).find(({ name }) => name === "Control / Select field / Open");
  assert.ok(open && "style" in open && open.style && "fill" in open.style, "選択肢を開いた書体の欄を押された状態にしていません");
  assert.deepEqual(open.style.fill, { type: "palette", id: "primary_050" });
    const used = raw.components.find(({ id }) => id === "fontFileMenu_used")?.node;
  assert.ok(used?.type === "frame" && used.children.some(({ name }) => name === "Control / Menu row with detail"));
});

test("反転は位置とサイズの節の切り換えと「⋯」メニューで行い、反転している向きを淡い紫の地で示す", async () => {
  const raw = await load();
  const document = resolveDocumentLayout(resolveDocumentInstances(raw));
  const nodes = (root: DocumentNode) => { const out: DocumentNode[] = []; const visit = (node: DocumentNode) => { out.push(node); if (node.type === "frame") node.children.forEach(visit); }; visit(root); return out; };
  const texts = (root: DocumentNode) => nodes(root).flatMap((node) => node.type === "text" ? [node.content] : []);
  for (const kind of ["frame", "text", "image", "rectangle", "path", "instance"]) {
    const definition = raw.components.find(({ id }) => id === `inspector_${kind}`)?.node;
    if (definition?.type !== "frame") assert.fail(`inspector_${kind} がありません`);
    const geometry = definition.children.find(({ name }) => name === "位置とサイズ");
    if (!geometry) assert.fail(`${kind}: 位置とサイズの節がありません`);
    const resolved = resolveDocumentLayout(resolveDocumentInstances({ ...raw, children: [{ ...geometry, x: 0, y: 0 }] })).children[0];
    const content = texts(resolved);
    assert.ok(content.indexOf("回転") < content.indexOf("左右に反転") && content.indexOf("左右に反転") < content.indexOf("上下に反転"), `${kind}: 回転の下に反転の切り換えがありません`);
  }
  for (const id of ["moreMenu", "moreMenu_hidden"]) {
    const menu = raw.components.find((item) => item.id === id)?.node;
    if (menu?.type !== "frame") assert.fail(`${id} がありません`);
    const resolved = resolveDocumentLayout(resolveDocumentInstances({ ...raw, children: [{ ...menu, x: 0, y: 0 }] })).children[0];
    const content = texts(resolved);
    for (const [label, shortcut] of [["左右に反転", "⇧H"], ["上下に反転", "⇧V"]]) assert.equal(content[content.indexOf(label) + 1], shortcut, `${id}: ${label}`);
  }
  const sheet = document.children.find((child) => child.id === "sheet_inspector");
  if (sheet?.type !== "frame") assert.fail("sheet_inspector がありません");
  const toggles = nodes(sheet).filter((node) => node.type === "frame" && node.name.startsWith("Control / Flip toggle /"));
  const pressed = toggles.filter((node) => node.type === "frame" && JSON.stringify(node.style.fill) === JSON.stringify({ type: "palette", id: "primary_050" }));
  assert.deepEqual(pressed.map((node) => texts(node)), [["左右に反転"]], "反転している向きだけを押された状態にしていません");
});

test("注記は「⋯」メニューから付け、付けた要素だけ見出しの直下に注記の節を出す", async () => {
  const raw = await load();
  const definition = (id: string) => {
    const node = raw.components.find((item) => item.id === id)?.node;
    if (node?.type !== "frame") assert.fail(`${id} がありません`);
    return node;
  };
  const sections = (node: DocumentNode & { type: "frame" }) => node.children.filter(({ name }) => name !== "Divider").map(({ name }) => name);
  for (const kind of ["frame", "text", "image", "rectangle", "path", "instance"]) assert.ok(!sections(definition(`inspector_${kind}`)).includes("注記"), `${kind}: 注記のない要素に注記の節があります`);
  assert.deepEqual(sections(definition("inspector_frame_annotation")), ["Selection", "注記", "位置とサイズ"]);
  const texts = (root: DocumentNode) => {
    const out: string[] = [];
    const visit = (node: DocumentNode) => { if (node.type === "text") out.push(node.content); if (node.type === "frame") node.children.forEach(visit); };
    visit(root);
    return out;
  };
  const annotated = resolveDocumentLayout(resolveDocumentInstances({ ...raw, children: [{ ...definition("inspector_frame_annotation"), x: 0, y: 0 }] })).children[0];
  const section = annotated.type === "frame" ? annotated.children.find(({ name }) => name === "注記") : undefined;
  if (section?.type !== "frame") assert.fail("注記の節がありません");
  assert.ok(texts(section).some((content) => content.includes("\n")), "注記の本文を複数行で出していません");
  for (const id of ["moreMenu", "moreMenu_hidden"]) {
    const menu = resolveDocumentLayout(resolveDocumentInstances({ ...raw, children: [{ ...definition(id), x: 0, y: 0 }] })).children[0];
    const content = texts(menu);
    assert.equal(content[content.indexOf("名前を変更") + 1], "注記を付ける", id);
  }
});

test("パスの線の節だけが、見出しを添えて線の端と角の形を選ぶ", async () => {
  const document = await load();
  const strokeSection = (kind: string) => {
    const inspector = document.components.find(({ id }) => id === `inspector_${kind}`)?.node;
    if (inspector?.type !== "frame") assert.fail(`inspector_${kind} がありません`);
    const section = inspector.children.find(({ name }) => name === "線");
    if (section?.type !== "frame") assert.fail(`inspector_${kind} に線の節がありません`);
    return section;
  };
  const path = strokeSection("path");
  for (const [label, choices] of [["端", ["平ら", "丸", "四角"]], ["角", ["尖り", "丸", "面取り"]]] as const) {
    const row = path.children.find(({ name }) => name === label);
    if (row?.type !== "frame") assert.fail(`線の節に「${label}」の行がありません`);
    const [caption, control] = row.children;
    assert.ok(caption.type === "text" && caption.content === label, `「${label}」の見出しがありません`);
    // 既定（平らな端と尖った角）を選んだ状態で描く。
    assert.ok(control.type === "instance" && control.componentRef === `segmented_${choices.join("_")}_0_212`, `「${label}」の選択肢が違います`);
  }
  for (const name of ["端", "角"]) assert.ok(!strokeSection("rectangle").children.some((child) => child.name === name), `矩形の線に「${name}」を出しています`);
});

test("線は太さの下で実線と破線を切り換え、破線では線と隙間の長さを並べる", async () => {
  const document = resolveDocumentLayout(resolveDocumentInstances(await load()));
  const sheet = document.children.find((child) => child.id === "sheet_inspector");
  if (sheet?.type !== "frame") assert.fail("sheet_inspector がありません");
  const texts = (node: DocumentNode): string[] => node.type === "text" ? [node.content] : node.type === "frame" ? node.children.flatMap(texts) : [];
  const findAll = (node: DocumentNode, match: (node: DocumentNode) => boolean): DocumentNode[] =>
    [...(match(node) ? [node] : []), ...(node.type === "frame" ? node.children.flatMap((child) => findAll(child, match)) : [])];
  const inspector = findAll(sheet, (node) => node.name === "Inspector / 矩形" && texts(node).includes("Drop zone"))[0];
  if (!inspector) assert.fail("破線の線を持つ矩形のプロパティがありません");
  const section = findAll(inspector, (node) => node.type === "frame" && texts(node)[0] === "線" && texts(node).includes("太さ"))[0];
  if (!section) assert.fail("線の節がありません");
  const labels = texts(section);
  const order = ["太さ", "実線", "破線", "線", "隙間", "全辺"].map((label, index) => labels.indexOf(label, index === 3 ? 1 : 0));
  assert.ok(order.every((position, index) => position >= 0 && (index === 0 || position > order[index - 1])), `線の節の並びが違います: ${labels.join(" / ")}`);
});

test("余白は角丸と同じく切り換えで4辺に分け、辺ごとに違う値ではまとめての欄を「混在」にする", async () => {
  const document = resolveDocumentInstances(await load());
  const contents = (node: DocumentNode, out: string[] = []): string[] => {
    if (node.type === "text") out.push(node.content);
    if (node.type === "frame") node.children.forEach((child) => contents(child, out));
    return out;
  };
  const findAll = (node: DocumentNode, name: string, out: DocumentNode[] = []): DocumentNode[] => {
    if (node.name === name) out.push(node);
    if (node.type === "frame") node.children.forEach((child) => findAll(child, name, out));
    return out;
  };
  const screen = document.children.find(({ id }) => id === "screen_panels_open");
  const sheet = document.children.find(({ id }) => id === "sheet_inspector");
  if (!screen || !sheet) assert.fail("画面かシートがありません");
  const [toggle] = findAll(screen, "Padding");
  assert.ok(toggle?.type === "frame" && toggle.children.some(({ name }) => name === "Control / Icon button / padding"), "余白の行に4辺の切り換えがありません");
  assert.equal(findAll(screen, "Padding sides").length, 0, "まとめて入力しているときは4辺を出さない");
  const [open] = findAll(sheet, "Padding sides");
  if (open?.type !== "frame") assert.fail("4辺の入力がありません");
  const labels = contents(open);
  for (const label of ["混在", "上", "下", "左", "右"]) assert.ok(labels.includes(label), `${label} がありません`);
});

test("組み合わせはインスタンスのプロパティで属性ごとに選び、定義の無い組み合わせになる値は薄くする。差分はアセットから組み合わせを選んで編集する", async () => {
  const raw = await load();
  const document = resolveDocumentLayout(resolveDocumentInstances(raw));
  const screen = document.children.find((child) => child.id === "screen_variants");
  if (screen?.type !== "frame") assert.fail("screen_variants がありません");
  const inspector = raw.components.find(({ id }) => id === "inspector_instance_variants")?.node;
  if (inspector?.type !== "frame") assert.fail("inspector_instance_variants がありません");
  const sections = inspector.children.map(({ name }) => name);
  assert.ok(sections.indexOf("組み合わせ") === sections.indexOf("コンポーネント") + 2, "組み合わせの節をコンポーネントの次に置いていません");
  const section = inspector.children.find(({ name }) => name === "組み合わせ");
  assert.ok(section?.type === "frame" && section.children.filter(({ name }) => name.startsWith("Control / Select field")).length === 2, "属性ごとの選ぶ欄がありません");

  const menu = screen.children.find(({ name }) => name === "Inspector / Variant value menu");
  if (menu?.type !== "frame") assert.fail("値の選択肢がありません");
  assert.equal(menu.x + menu.width, 1160 - 8, "選択肢をプロパティの左隣に開いていません");
  const open: { y: number } | undefined = (() => {
    let found: { y: number } | undefined;
    const visit = (node: DocumentNode, offsetY: number) => {
      const y = offsetY + node.y;
      if (node.name === "Control / Select field / Open") found = { y };
      if (node.type === "frame") node.children.forEach((child) => visit(child, y));
    };
    screen.children.forEach((child) => visit(child, 0));
    return found;
  })();
  assert.equal(menu.y, open?.y, "選択肢を開いた欄の上端にそろえていません");
  const texts = (node: DocumentNode): { content: string; color: unknown }[] => node.type === "text" ? [{ content: node.content, color: node.style.color }] : node.type === "frame" ? node.children.flatMap(texts) : [];
  const [regular, compact] = ["Regular", "Compact"].map((label) => texts(menu).find(({ content }) => content === label));
  assert.notDeepEqual(compact?.color, regular?.color, "定義の無い組み合わせになる値を薄くしていません");

  const edit = document.children.find((child) => child.id === "screen_variant_edit");
  if (edit?.type !== "frame") assert.fail("screen_variant_edit がありません");
  assert.ok(!edit.children.some(({ name }) => name === "Selection outline"), "組み合わせの編集中にキャンバスの要素を選んでいます");
  const variantInspector = raw.components.find(({ id }) => id === "inspector_variant")?.node;
  if (variantInspector?.type !== "frame") assert.fail("inspector_variant がありません");
  const diff = variantInspector.children.find(({ name }) => name === "差分");
  assert.ok(diff?.type === "frame" && diff.children.filter(({ name }) => name === "Inspector / Override row").length === 4, "差分の節に定義の要素を並べていません");
  const assets = raw.components.find(({ id }) => id === "assetsComponentVariants")?.node;
  assert.ok(assets?.type === "frame" && assets.children.filter(({ name }) => name.startsWith("Assets / Variant row")).length === 3, "アセットに組み合わせの行がありません");
});
