import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { createAgentApi } from "../src/agent/api.ts";
import { createHistory } from "../src/document/history.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { setLayoutPositioning } from "../src/document/commands/index.ts";
import { document, frame, rectangle, success, text } from "./support/factories.ts";
import type { Document, DocumentNode, FrameNode } from "../src/document/types.ts";
import { type LayoutMeasure, resolveDocumentLayout } from "../src/document/layout.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const measure: LayoutMeasure = (node) => node.type === "text" ? { width: node.content.length * 10, height: 20 } : { width: node.width, height: node.height };
const hug = { mode: "hug" as const };

// 横並びのボタンの右上に、並びから外したバッジを重ねる。
function design(badge: Partial<DocumentNode> = { layoutPositioning: "absolute" }): Document {
  return document(frame({ id: "button", layoutMode: "horizontal", padding: 10, gap: 8, widthConstraint: hug, heightConstraint: hug, children: [
    rectangle({ id: "icon", width: 16, height: 16 }),
    text({ id: "label", content: "Inbox", widthConstraint: hug, heightConstraint: hug }),
    rectangle({ id: "badge", x: 70, y: -6, width: 12, height: 12, ...badge } as Partial<DocumentNode> as never),
  ] }));
}

function resolved(doc: Document): FrameNode {
  return resolveDocumentLayout(doc, { measure }).children[0] as FrameNode;
}

test("絶対位置の子は並びと内容に合わせる大きさに入れず、格納した位置に置いて、重なり順は保つ", () => {
  const button = resolved(design());
  assert.deepEqual([button.width, button.height], [10 + 16 + 8 + 50 + 10, 10 + 20 + 10]);
  assert.deepEqual(button.children.map((child) => [child.id, child.x, child.y]), [["icon", 10, 10], ["label", 34, 10], ["badge", 70, -6]]);
  const flowing = resolved(design({}));
  assert.equal(flowing.width, 10 + 16 + 8 + 50 + 8 + 12 + 10, "並びに従うと、バッジも並べて幅に入る");
});

test("絶対位置を保存し、並びに従う既定は書かない", () => {
  const json = JSON.parse(success(serializeDocument(design())));
  assert.equal(json.children[0].children[2].layoutPositioning, "absolute");
  assert.equal("layoutPositioning" in json.children[0].children[0], false);
  assert.deepEqual(success(parseDocument(JSON.stringify(json))), design());
  const broken = structuredClone(json);
  broken.children[0].children[2].layoutPositioning = "fixed";
  assert.equal(parseDocument(JSON.stringify(broken)).type, "Failure");
});

test("絶対位置にするときは並びで決まっていた位置と大きさに置き、並びに戻すと印を外す", () => {
  const doc = design({});
  const badge = resolved(doc).children[2];
  const absolute = success(setLayoutPositioning(doc, "badge", "absolute", badge));
  const stored = (absolute.children[0] as FrameNode).children[2];
  assert.deepEqual([stored.layoutPositioning, stored.x, stored.y], ["absolute", badge.x, badge.y]);
  const back = success(setLayoutPositioning(absolute, "badge", "auto"));
  assert.equal("layoutPositioning" in (back.children[0] as FrameNode).children[2], false);
  assert.equal(success(setLayoutPositioning(back, "badge", "auto")), back);
  assert.equal(setLayoutPositioning(doc, "badge", "fixed" as never).type, "Failure");
});

test("プロパティは自動レイアウトの子にだけ絶対位置の切り替えを出す", () => {
  const noOp = () => {};
  const handlers = { onRename: noOp, onGeometry: noOp, onRotation: noOp, onOpacity: noOp, onShadow: noOp, onBlur: noOp, onMask: noOp,
    onTextContent: noOp, onTextStyle: noOp, onTextMarkRange: noOp, onShapeStyle: noOp, onFrameStyle: noOp, onFrameLayout: noOp,
    onSizeConstraint: noOp, onImageStyle: noOp, onPath: noOp, onDuplicate: noOp, onDelete: noOp, onReorder: noOp, onExportFrame: noOp,
    onCopyId: noOp, onOpenAnimation: noOp, onAddAnimation: noOp, isExporting: false, onCreateComponent: noOp, onGoToDefinition: noOp, onSetOverride: noOp, onResetOverride: noOp, onDetach: noOp, onLayoutPositioning: noOp };
  const badge = rectangle({ id: "badge", layoutPositioning: "absolute" });
  assert.match(renderToStaticMarkup(<Inspector {...handlers} selected={badge} inAutoLayout />), /<input type="checkbox" checked=""\/>.*絶対位置（並びから外す）/);
  assert.doesNotMatch(renderToStaticMarkup(<Inspector {...handlers} selected={badge} />), /絶対位置/);
});

test("MCP で絶対位置を切り替え、要素の情報に返す", () => {
  let current = design({});
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; }, measure });
  const result = dispatchAgentRequest(api, "set_layout_positioning", { id: "badge", positioning: "absolute" });
  assert.equal(result.ok, true);
  assert.deepEqual([result.data.layoutPositioning, result.data.x], ["absolute", 10 + 16 + 8 + 50 + 8]);
  assert.equal(dispatchAgentRequest(api, "set_layout_positioning", { id: "badge", positioning: "auto" }).data.layoutPositioning, undefined);
  assert.equal(dispatchAgentRequest(api, "set_layout_positioning", { id: "badge", positioning: "fixed" }).ok, false);
});
