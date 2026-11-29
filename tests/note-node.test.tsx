import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { CanvasNodes } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { createAgentApi } from "../src/agent/api.ts";
import { createHistory } from "../src/document/history.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { LayersPanel } from "../src/pages/editor/components/organisms/LayersPanel/LayersPanel.tsx";
import { renderFramePng } from "../src/export/framePng.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { addNode, fillSlot, reparentNode, setNote } from "../src/document/commands/index.ts";
import { component, document, failure, frame, instance, note, rectangle, success } from "./support/factories.ts";
import type { Document, DocumentNode } from "../src/document/types.ts";
import { exportableNotes, noteLabel } from "../src/document/notes.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const interaction = { onNodePointerDown() {}, onResizePointerDown() {}, onNodePointerMove() {}, onNodePointerUp() {}, onImageError() {} };

test("メモは本文と書き出しの扱いだけを保存し、既定値（書き出さない）は省く", () => {
  const memo = note({ id: "memo", x: 400, y: 20, content: "余白は 24px\nCover は 4:3" });
  const saved = success(serializeDocument(document(memo)));
  const wire = JSON.parse(saved).children[0];
  assert.deepEqual(wire, { id: "memo", name: "メモ", x: 400, y: 20, width: 240, height: 40, heightConstraint: { mode: "hug" }, type: "note", content: "余白は 24px\nCover は 4:3" });
  assert.deepEqual(success(parseDocument(saved)).children[0], memo);
  const exported = success(serializeDocument(document({ ...memo, exportable: true })));
  assert.equal(JSON.parse(exported).children[0].exportable, true);
});

test("メモは文書の最上位にだけ置け、フレーム・コンポーネント・slot の中には置けない", () => {
  const memo = note({ id: "memo" });
  const nested = JSON.stringify({ version: 1, children: [{ id: "f", name: "F", type: "frame", x: 0, y: 0, width: 100, height: 100, style: { fill: null },
    children: [{ id: "memo", name: "メモ", type: "note", x: 0, y: 0, width: 240, height: 40, content: "" }] }] });
  assert.match(JSON.stringify(failure(parseDocument(nested))), /最上位/);
  assert.equal(serializeDocument({ ...document(), components: [component({ node: frame({ id: "root", children: [memo] }) })] }).type, "Failure");

  const base = document(frame({ id: "screen" }), memo);
  assert.match(failure(addNode(base, { type: "note", parentId: "screen", x: 0, y: 0, width: 240, height: 40 })).message, /最上位/);
  assert.match(failure(reparentNode(base, "memo", { parentId: "screen" })).message, /最上位/);
  const slotted: Document = { ...document(instance({ id: "use", componentRef: "cp" }), memo),
    components: [component({ id: "cp", node: frame({ id: "root", children: [frame({ id: "slot", slot: true })] }) })] };
  assert.match(failure(fillSlot(slotted, "use", "slot", ["memo"])).message, /slot/);
});

test("メモを作ると高さを本文に合わせ、本文と書き出しの扱いを変えられる", () => {
  const created = success(addNode(document(), { type: "note", content: "確認", x: 10, y: 20, width: 240, height: 40 }));
  assert.equal(created.node.name, "メモ 1");
  assert.deepEqual(created.node.type === "note" ? [created.node.content, created.node.exportable, created.node.heightConstraint.mode] : [], ["確認", false, "hug"]);
  const updated = success(setNote(created.document, created.node.id, { content: "書き直した", exportable: true }));
  const memo = updated.children[0];
  assert.deepEqual(memo.type === "note" ? [memo.content, memo.exportable] : [], ["書き直した", true]);
  assert.equal(success(setNote(updated, created.node.id, { content: "書き直した" })), updated, "変わらなければ同じ文書を返す");
  assert.equal(setNote(document(rectangle({ id: "box" })), "box", { content: "x" }).type, "Failure");
});

test("高さは、余白の内側の幅で本文を折り返した高さに上下の余白を足す", () => {
  const measured: { content: string; wrapWidth?: number }[] = [];
  const measure = (node: DocumentNode, wrapWidth?: number) => {
    if (node.type === "text") measured.push({ content: node.content, wrapWidth });
    return { width: node.width, height: node.type === "text" ? 32 : node.height };
  };
  const [memo] = resolveDocumentLayout(document(note({ content: "二行の\nメモ" })), { measure }).children;
  assert.deepEqual(measured, [{ content: "二行の\nメモ", wrapWidth: 216 }]);
  assert.equal(memo.height, 32 + 24);
});

test("キャンバスでは淡い紫の札に本文を描き、レイヤーとプロパティは本文の1行目を名前の代わりに出す", () => {
  const memo = note({ id: "memo", content: "\n  カードの余白は 24px。\nCover は 4:3" });
  assert.equal(noteLabel(memo), "カードの余白は 24px。");
  assert.equal(noteLabel(note({ content: " " })), "メモ");
  const canvas = renderToStaticMarkup(<CanvasNodes nodes={[memo]} selectedId={null} interaction={interaction} />);
  assert.match(canvas, /class="canvas-node canvas-note" aria-label="カードの余白は 24px。"/);
  assert.match(canvas, /background:#eae2f8;border-radius:8px/);
  assert.match(canvas, /Cover は 4:3/);

  const layers = renderToStaticMarkup(<LayersPanel nodes={[memo]} selectedId={null} onSelect={() => {}} onReorder={() => {}} />);
  assert.match(layers, /<span class="layer-name">カードの余白は 24px。<\/span>/);

  const noop = () => {};
  const inspector = renderToStaticMarkup(<Inspector selected={memo} onRename={noop} onGeometry={noop} onRotation={noop} onOpacity={noop} onShadows={noop} onBlur={noop}
    onMask={noop} onTextContent={noop} onTextStyle={noop} onTextMarkRange={noop} onShapeStyle={noop} onFrameStyle={noop} onFrameLayout={noop} onSizeConstraint={noop}
    onImageStyle={noop} onPath={noop} onDuplicate={noop} onDelete={noop} onReorder={noop} onExportFrame={noop} onCopyId={noop} onOpenAnimation={noop}
    onAddAnimation={noop} isExporting={false} onCreateComponent={noop} onGoToDefinition={noop} onSetOverride={noop} onResetOverride={noop} onDetach={noop} />);
  const sections = [...inspector.matchAll(/<section class="inspector-section" aria-labelledby="inspector-([a-z]+)"/g)].map(([, id]) => id);
  assert.deepEqual(sections, ["geometry", "note"], "見た目・効果・アニメーションの節は出さない");
  assert.match(inspector, /<span class="inspector-note-title">カードの余白は 24px。<\/span>/);
  assert.match(inspector, /aria-label="メモの本文"/);
  assert.match(inspector, /PNG 書き出しに含める/);
});

test("PNG には、含める設定でフレームに重なるメモだけを、フレームの左上を原点にして最前面に描く", async () => {
  const screen = frame({ id: "screen", x: 100, y: 100, width: 400, height: 300 });
  const design = document(screen,
    note({ id: "inside", x: 450, y: 120, content: "描く", exportable: true }),
    note({ id: "hidden", x: 450, y: 120, content: "含めない" }),
    note({ id: "away", x: 900, y: 900, content: "離れている", exportable: true }));
  const notes = exportableNotes(design, { x: 100, y: 100, width: 400, height: 300 });
  assert.deepEqual(notes.map(({ id, x, y }) => [id, x, y]), [["inside", 350, 20]]);

  const fills: { fillStyle: unknown; text?: string }[] = [];
  const ctx = new Proxy({ measureText: () => ({ width: 10 }), letterSpacing: "0px" } as Record<string | symbol, unknown>, {
    get: (target, key) => key in target ? target[key]
      : key === "fill" ? () => { fills.push({ fillStyle: target.fillStyle }); }
        : key === "fillText" ? (text: string) => { if (text) fills.push({ fillStyle: target.fillStyle, text }); }
          : () => ({ addColorStop() {} }),
    set: (target, key, value) => { target[key] = value; return true; },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"], { type: "image/png" })) };
  const environment = { createCanvas: () => canvas as unknown as HTMLCanvasElement, loadImage: async () => ({ naturalWidth: 1, naturalHeight: 1 }) as HTMLImageElement };
  success(await renderFramePng({ ...screen, style: { ...screen.style, fill: "#ffffff" } }, environment, { notes }));
  assert.deepEqual(fills, [{ fillStyle: "#ffffff" }, { fillStyle: "#eae2f8" }, { fillStyle: "#3b3b3b", text: "描く" }]);
});

test("MCP でメモを置き、本文と書き出しの扱いを変え、要素の情報で読める", () => {
  let current = document(frame({ id: "screen" }));
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; } });
  const added = dispatchAgentRequest(api, "add_element", { type: "note", content: "見出しは 32px", x: 500, y: 0 });
  assert.equal(added.ok, true);
  assert.deepEqual([added.data.type, added.data.content, added.data.exportable, added.data.width, added.data.parentId], ["note", "見出しは 32px", false, 240, null]);
  assert.equal(dispatchAgentRequest(api, "add_element", { type: "note", content: "x", x: 0, y: 0, parentId: "screen" }).ok, false, "parentId は受け取らない");
  const changed = dispatchAgentRequest(api, "set_note", { id: added.data.id, exportable: true });
  assert.deepEqual([changed.data.content, changed.data.exportable], ["見出しは 32px", true]);
  assert.equal(dispatchAgentRequest(api, "set_note", { id: added.data.id }).ok, false);
  assert.equal(dispatchAgentRequest(api, "set_note", { id: "screen", content: "x" }).ok, false);
  assert.equal(dispatchAgentRequest(api, "reparent_element", { id: added.data.id, parentId: "screen" }).ok, false);
});
