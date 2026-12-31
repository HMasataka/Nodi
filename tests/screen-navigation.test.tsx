import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";

import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import type { Document } from "../src/document/types.ts";
import { InteractionsSection } from "../src/pages/editor/components/organisms/Inspector/InteractionsSection.tsx";
import { NavigationArrow } from "../src/pages/editor/components/organisms/Canvas/CanvasGuides.tsx";
import { openEditorPage } from "./support/editorPage.tsx";
import { PreviewStage } from "../src/pages/editor/components/organisms/PreviewStage/PreviewStage.tsx";
import { renderToStaticMarkup } from "react-dom/server";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { component, document, frame, instance, nodeOf, rectangle, success } from "./support/factories.ts";
import { deleteNode, findNode } from "../src/document/commands/index.ts";
import { fakeEvent, mount } from "./support/mount.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const go = (frameId: string) => ({ type: "navigate" as const, frameId });
const back = { type: "back" as const };

beforeEach(() => { vi.stubGlobal("requestAnimationFrame", () => 1); vi.stubGlobal("cancelAnimationFrame", () => {}); });

/** ログイン・ホーム・ヘルプの3画面。ログインには、押すとホームへ進むボタンと、行き先だけをヘルプに変えたボタンを置く。 */
function design(): Document {
  const button = component({ id: "button", node: frame({ id: "button-root", name: "ボタン", interactions: { click: go("home") }, children: [rectangle({ id: "label", name: "文字" })] }) });
  return { ...document(
    frame({ id: "login", name: "ログイン", width: 390, height: 800, children: [
      instance({ id: "enter", name: "入る", componentRef: "button" }), instance({ id: "ask", name: "聞く", componentRef: "button", interactions: { click: go("help") } }),
      instance({ id: "idle", name: "動かない", componentRef: "button", interactions: { click: { type: "none" } } }),
    ] }),
    frame({ id: "home", name: "ホーム", x: 600, width: 1024, height: 800, children: [frame({ id: "bar", name: "バー", interactions: { click: back }, children: [rectangle({ id: "arrow", name: "戻る" })] })] }),
    frame({ id: "help", name: "ヘルプ", x: 1800, width: 300, height: 800, children: [rectangle({ id: "leave", name: "閉じる", interactions: { click: back } })] }),
  ), components: [button] };
}

async function openPreview() {
  let doc = design();
  const view = await mount(() => <PreviewStage design={doc} frame={nodeOf(doc.children[0], "frame")} onClose={() => {}} />);
  return {
    view,
    press: async (label: string, index = 0) => {
      const element = view.all(({ props }) => props["aria-label"] === label)[index];
      assert.ok(element, `要素がありません: ${label}`);
      await view.act(() => element.props.onClick(fakeEvent(element)));
    },
    shown: () => {
      const [artboard] = view.all(({ props }) => props.className === "preview-artboard");
      const screen = artboard.descendants.find(({ props }) => props["data-frame-id"])!;
      return `${screen.props["aria-label"]} · ${artboard.props.style.width} px`;
    },
    canvas: () => view.all(({ props }) => props.className === "preview-canvas")[0],
    setWidth: (width: number) => view.act(() => { const field = view.all(({ props }) => props.role === "radio").find((radio) => radio.textContent === String(width))!; field.props.onClick(fakeEvent(field)); }),
    remove: (id: string) => { doc = success(deleteNode(doc, id)); return view.update(); },
  };
}

test("押した要素の行き先の画面に切り替わり、前の画面へ戻れる。インスタンスは行き先を変えたり打ち消したりできる", async () => {
  const { press, shown, canvas } = await openPreview();
  const first = canvas();
  await press("動かない");
  assert.equal(shown(), "ログイン · 390 px");
  await press("文字", 0);
  assert.equal(shown(), "ホーム · 1024 px");
  assert.notEqual(canvas(), first, "先頭の位置から出すため、スクロールする枠を作り直す");
  await press("戻る");
  assert.equal(shown(), "ログイン · 390 px");
  await press("聞く");
  assert.equal(shown(), "ヘルプ · 300 px");
  await press("閉じる");
  assert.equal(shown(), "ログイン · 390 px");
});

test("変えた幅は画面を切り替えても保ち、見ている画面が消えたら前の画面に戻る", async () => {
  const { press, shown, setWidth, remove } = await openPreview();
  await setWidth(768);
  await press("入る");
  assert.equal(shown(), "ホーム · 768 px");
  await remove("home");
  assert.equal(shown(), "ログイン · 768 px");
});

test("プロパティで行き先を選び、インスタンスでは定義に従うか打ち消すかも選べる", async () => {
  const doc = design();
  const changes: unknown[] = [];
  const open = async (id: string) => {
    const view = await mount(() => <InteractionsSection node={findNode(doc, id)!} editing={false} components={doc.components} destinations={[{ id: "login", name: "ログイン" }, { id: "home", name: "ホーム" }]} onInteractions={(patch) => { changes.push(patch); }} />);
    const [select] = view.all((element) => element.tagName === "select");
    const options = select.childNodes.map((option) => option.textContent);
    return { options, chosen: options[Number(select.props.value)], choose: (label: string) => select.props.onChange({ currentTarget: { value: String(options.indexOf(label)) } }) };
  };
  const plain = await open("leave");
  assert.deepEqual([plain.chosen, plain.options], ["前の画面に戻る", ["なし", "前の画面に戻る", "ログイン", "ホーム"]]);
  for (const label of ["ホーム", "前の画面に戻る", "なし"]) plain.choose(label);
  const placed = await open("enter");
  assert.deepEqual([placed.chosen, placed.options.slice(0, 2)], ["定義のまま", ["定義のまま", "なし"]]);
  placed.choose("なし");
  assert.deepEqual(changes, [{ click: go("home") }, { click: back }, { click: null }, { click: { type: "none" } }]);
});

test("選んでいる要素の行き先だけを矢印で示し、行き先を選ぶと1回の変更として残る", async () => {
  const page = await openEditorPage({ "/a.nodi": success(serializeDocument(design())) });
  await page.open("/a.nodi");
  const canvas = () => page.props.Canvas;
  assert.equal(canvas().navigation, undefined);
  await page.act(() => page.props.LayersPanel.onSelect("enter", false));
  assert.deepEqual([canvas().navigation.from.x, canvas().navigation.to.x], [0, 600]);
  await page.act(() => page.props.Inspector.onInteractions({ click: go("help") }));
  assert.equal(canvas().navigation.to.x, 1800);
  assert.deepEqual(page.props.Inspector.selected.interactions, { click: go("help") });
  await page.act(() => page.props.FileChip.onUndo());
  assert.equal(page.props.Inspector.selected.interactions, undefined);
});

test("矢印は、行き先のある側の辺から行き先の手前の辺へ引く", () => {
  const box = (x: number, y: number) => ({ x, y, width: 10, height: 10 });
  const line = (to: { x: number; y: number }) => renderToStaticMarkup(<NavigationArrow from={box(0, 0)} to={{ ...to, width: 10, height: 10 }} zoom={1} />).match(/x1="(\S+)" y1="(\S+)" x2="(\S+)" y2="(\S+)"/)!.slice(1).map(Number);
  assert.deepEqual([line(box(100, 0)), line(box(-100, 0)), line(box(0, 100)), line(box(0, -100))], [[10, 5, 100, 5], [0, 5, -90, 5], [5, 10, 5, 100], [5, 0, 5, -90]]);
});

test("MCP の set_interactions で付け外しし、ない行き先は断る", () => {
  const editor = agentEditor(design());
  const request = (args: object) => dispatchAgentRequest(editor.api, "set_interactions", args);
  assert.deepEqual(responseData(request({ id: "arrow", click: go("help") })).interactions, { click: go("help") });
  assert.deepEqual(success(parseDocument(success(serializeDocument(editor.document)))), editor.document);
  assert.equal(responseData(request({ id: "arrow", click: null })).interactions, undefined);
  const unchanged = editor.document;
  for (const args of [{ id: "arrow" }, { id: "arrow", click: go("missing") }, { id: "arrow", hover: back }, { id: "arrow", click: { type: "none" } }, { id: "enter", hover: { type: "variant", values: { a: "b" } } }]) assert.equal(request(args).ok, false, JSON.stringify(args));
  assert.equal(editor.document, unchanged);
});
