import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { createAgentApi } from "../src/agent/api.ts";
import { createHistory } from "../src/document/history.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { renderFramePng } from "../src/export/framePng.ts";
import { document, frame, icon, success, text } from "./support/factories.ts";
import type { Document, DocumentNode, FrameNode, SizeConstraint, TextNode } from "../src/document/types.ts";
import { type LayoutMeasure, resolveDocumentLayout } from "../src/document/layout.ts";
import { setNodeGeometry, setNodeSizeConstraint } from "../src/document/commands/index.ts";

// 1文字 10px・1行 20px で、折り返し幅に収まる文字数ごとに改行したとする計測。
const measure: LayoutMeasure = (node, wrapWidth) => {
  if (node.type !== "text") return { width: node.width, height: node.height };
  const perLine = wrapWidth === undefined ? Infinity : Math.max(1, Math.floor(wrapWidth / 10));
  const lines = Math.ceil(node.content.length / perLine);
  return { width: Math.min(node.content.length, perLine) * 10, height: lines * 20 };
};
const hug: SizeConstraint = { mode: "hug" };
const fill: SizeConstraint = { mode: "fill" };

function resolve(...children: DocumentNode[]): DocumentNode[] {
  return resolveDocumentLayout(document(...children), { measure }).children;
}
const size = (node: DocumentNode | undefined) => node ? [node.width, node.height] : [];

test("自由配置のテキストを、自動幅・幅固定で高さ自動・固定で測り分け、位置は保つ", () => {
  const label = (overrides: Partial<TextNode>) => text({ x: 5, y: 7, width: 30, height: 99, content: "Continue", ...overrides });
  const [auto, wrapped, fixed, clamped] = resolve(
    label({ id: "auto", widthConstraint: hug, heightConstraint: hug }),
    label({ id: "wrapped", heightConstraint: hug }),
    label({ id: "fixed" }),
    label({ id: "clamped", widthConstraint: { mode: "hug", max: 50 }, heightConstraint: hug }),
  );
  assert.deepEqual([auto.x, auto.y, ...size(auto)], [5, 7, 80, 20]);
  assert.deepEqual(size(wrapped), [30, 60], "幅 30 で 3 文字ずつ折り返して 3 行");
  assert.deepEqual(size(fixed), [30, 99]);
  assert.deepEqual(size(clamped), [50, 40], "最大幅で止め、その幅で折り返す");
  // 並べ方が「なし」のフレームの中でも測る。
  const [board] = resolve(frame({ id: "board", children: [label({ id: "inside", widthConstraint: hug, heightConstraint: hug })] }));
  assert.deepEqual(size((board as FrameNode).children[0]), [80, 20]);
});

// アイコンと文字を横に並べたボタン。幅も高さも内容に合わせる。
function button(content: string, overrides: Partial<FrameNode> = {}): FrameNode {
  return frame({ id: `button-${content}`, x: 0, y: 0, width: 10, height: 10, layoutMode: "horizontal", padding: 12, gap: 8, alignItems: "center",
    widthConstraint: hug, heightConstraint: hug, children: [
      icon({ id: `icon-${content}`, width: 16, height: 16 }),
      text({ id: `label-${content}`, content, widthConstraint: hug, heightConstraint: hug }),
    ], ...overrides });
}

test("自動レイアウトのフレームを内容に合わせると、文字の長さでボタンの幅が決まり、親の並びにもその大きさで入る", () => {
  const [short, long] = resolve(button("OK"), button("Continue"));
  assert.deepEqual(size(short), [12 + 16 + 8 + 20 + 12, 12 + 20 + 12]);
  assert.deepEqual(size(long), [12 + 16 + 8 + 80 + 12, 44]);
  assert.deepEqual((long as FrameNode).children.map(({ x, y }) => [x, y]), [[12, 14], [36, 12]]);

  const toolbar = frame({ id: "toolbar", width: 400, height: 100, layoutMode: "horizontal", gap: 10, children: [button("OK"), button("Continue")] });
  const [resolved] = resolve(toolbar);
  assert.deepEqual((resolved as FrameNode).children.map((child) => [child.x, ...size(child)]), [[0, 68, 44], [78, 128, 44]]);
});

test("幅を固定し高さを内容に合わせた縦並びのフレームは、伸縮で幅いっぱいに折り返した文字の高さで決まる", () => {
  const card = frame({ id: "card", width: 60, height: 10, layoutMode: "vertical", padding: 5, gap: 4, heightConstraint: hug, children: [
    text({ id: "title", content: "Title", widthConstraint: fill, heightConstraint: hug }),
    text({ id: "body", content: "abcdefghij", widthConstraint: fill, heightConstraint: hug }),
  ] });
  const [resolved] = resolve(card);
  assert.deepEqual(size(resolved), [60, 5 + 20 + 4 + 40 + 5], "内寸 50 で Title は 1 行、本文は 5 文字ずつ 2 行");
});

test("内容に合わせる親の中の伸縮の子は、伸ばす先がないので格納した大きさで並べる", () => {
  const row = frame({ id: "row", layoutMode: "horizontal", widthConstraint: hug, heightConstraint: hug, children: [
    text({ id: "a", content: "abc", widthConstraint: hug, heightConstraint: hug }),
    frame({ id: "spacer", width: 40, height: 10, widthConstraint: fill, heightConstraint: fill }),
  ] });
  const [resolved] = resolve(row);
  assert.deepEqual(size(resolved), [70, 20]);
  assert.deepEqual((resolved as FrameNode).children.map(size), [[30, 20], [40, 10]]);
});

test("PNG は編集画面と同じ計測で内容に合わせた大きさに描く", async () => {
  const filled: [number, number][][] = [];
  let lineTos: [number, number][] = [];
  const ctx = new Proxy({ measureText: (value: string) => ({ width: value.length * 8 }), letterSpacing: "0px" } as Record<string | symbol, unknown>, {
    get: (target, key) => key in target ? target[key]
      : key === "beginPath" ? () => { lineTos = []; }
        : key === "lineTo" ? (x: number, y: number) => lineTos.push([x, y])
          : key === "fill" ? () => filled.push(lineTos)
            : () => ({ addColorStop() {} }),
    set: (target, key, value) => { target[key] = value; return true; },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"], { type: "image/png" })) };
  const environment = { createCanvas: () => canvas as unknown as HTMLCanvasElement, loadImage: async () => ({ naturalWidth: 1, naturalHeight: 1 }) as HTMLImageElement };
  const screen = frame({ id: "screen", width: 300, height: 100, style: { fill: null }, children: [button("Continue", { style: { fill: "#ff0000" } })] });
  success(await renderFramePng(screen, environment));
  // 背景の矩形の右端（最初に塗った図形の最大 x）が、文字幅 8×8+4 に余白・アイコン・間隔を足した幅になる。
  assert.equal(Math.max(...filled[0].map(([x]) => x)), 12 + 16 + 8 + (8 * 8 + 4) + 12);
});

test("内容に合わせた向きの大きさを手で変えると固定に切り替え、変えなかった向きは内容に合わせたまま保つ", () => {
  const doc: Document = document(text({ id: "label", width: 30, height: 99, content: "Continue", widthConstraint: hug, heightConstraint: hug }));
  const shown = { x: 0, y: 0, width: 80, height: 20 };
  const moved = success(setNodeGeometry(doc, "label", { ...shown, x: 10 }, shown)).children[0];
  assert.deepEqual([moved.x, moved.width, moved.height, moved.widthConstraint.mode, moved.heightConstraint.mode], [10, 30, 99, "hug", "hug"]);
  const widened = success(setNodeGeometry(doc, "label", { ...shown, width: 120 }, shown)).children[0];
  assert.deepEqual([widened.width, widened.height, widened.widthConstraint.mode, widened.heightConstraint.mode], [120, 99, "fixed", "hug"]);
  // 固定へ切り替えると、見ていた大きさを格納して見た目を保つ。
  const fixed = success(setNodeSizeConstraint(doc, "label", "width", { mode: "fixed" }, { width: 80, height: 20 })).children[0];
  assert.deepEqual([fixed.width, fixed.widthConstraint.mode], [80, "fixed"]);
  const noShown = success(setNodeSizeConstraint(doc, "label", "width", { mode: "fixed" })).children[0];
  assert.equal(noShown.width, 30);
});

test("プロパティの位置とサイズには、内容に合わせる向きだけ解決後の大きさを出す", () => {
  const noOp = () => {};
  const handlers = { onRename: noOp, onGeometry: noOp, onRotation: noOp, onOpacity: noOp, onShadow: noOp, onBlur: noOp, onMask: noOp,
    onTextContent: noOp, onTextStyle: noOp, onTextMarkRange: noOp, onShapeStyle: noOp, onFrameStyle: noOp, onFrameLayout: noOp,
    onSizeConstraint: noOp, onImageStyle: noOp, onPath: noOp, onDuplicate: noOp, onDelete: noOp, onReorder: noOp, onExportFrame: noOp,
    onCopyId: noOp, onOpenAnimation: noOp, onAddAnimation: noOp, isExporting: false, onCreateComponent: noOp, onGoToDefinition: noOp, onSetOverride: noOp, onResetOverride: noOp, onDetach: noOp };
  const selected = text({ width: 30, height: 99, heightConstraint: hug });
  const markup = renderToStaticMarkup(<Inspector {...handlers} selected={selected} shownGeometry={{ x: 0, y: 0, width: 80, height: 60 }} />);
  assert.match(markup, />W<\/label><input[^>]*value="30"/);
  assert.match(markup, />H<\/label><input[^>]*value="60"/);
});

test("MCP でサイズモードを変え、要素の情報にサイズモードと解決後の大きさを返す", () => {
  let current: Document = document(text({ id: "label", width: 30, height: 99, content: "Continue" }));
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; }, measure });
  assert.equal(dispatchAgentRequest(api, "set_size_constraint", { id: "label", axis: "width", mode: "hug", max: 200 }).ok, true);
  const element = dispatchAgentRequest(api, "set_size_constraint", { id: "label", axis: "height", mode: "hug" });
  assert.deepEqual([element.data.widthConstraint, element.data.heightConstraint, element.data.resolved],
    [{ mode: "hug", max: 200 }, { mode: "hug" }, { x: 0, y: 0, width: 80, height: 20 }]);
  assert.equal(dispatchAgentRequest(api, "set_size_constraint", { id: "label", axis: "width", max: null }).data.widthConstraint.max, undefined);
  assert.equal(dispatchAgentRequest(api, "set_size_constraint", { id: "label", axis: "width" }).ok, false);
  // 位置だけ変えれば内容に合わせたまま、幅を変えれば幅は固定になる。
  assert.equal(dispatchAgentRequest(api, "set_element_geometry", { id: "label", x: 4, y: 0, width: 80, height: 20 }).data.widthConstraint.mode, "hug");
  const resized = dispatchAgentRequest(api, "set_element_geometry", { id: "label", x: 4, y: 0, width: 50, height: 20 }).data;
  assert.deepEqual([resized.width, resized.widthConstraint, resized.heightConstraint], [50, undefined, { mode: "hug" }]);
  assert.deepEqual(resized.resolved, { x: 4, y: 0, width: 50, height: 40 });
});
