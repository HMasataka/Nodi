import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { createAgentApi } from "../src/agent/api.ts";
import { createHistory } from "../src/document/history.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { FrameLayoutEditor } from "../src/pages/editor/components/molecules/FrameLayoutEditor/FrameLayoutEditor.tsx";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { component, document, frame, instance, rectangle, sides, success } from "./support/factories.ts";
import type { Document, DocumentNode } from "../src/document/types.ts";
import { overrideValueIssues, parseDocument, serializeDocument } from "../src/persistence/format.ts";
import { setFrameLayout, setInstanceOverride } from "../src/document/commands/index.ts";

const uneven = { top: 10, right: 20, bottom: 30, left: 40 };

function wireOf(node: DocumentNode) {
  return JSON.parse(success(serializeDocument(document(node)))).children[0];
}

test("余白は全辺共通の数値か4辺で読み、4辺が同じなら数値に、すべて0なら省いて保存する", () => {
  assert.equal(wireOf(frame({ layoutMode: "vertical", padding: 16 })).padding, 16);
  assert.equal(Object.hasOwn(wireOf(frame({ layoutMode: "vertical", padding: 0 })), "padding"), false);
  assert.deepEqual(wireOf(frame({ layoutMode: "vertical", padding: uneven })).padding, uneven);

  const stored = document(frame({ layoutMode: "vertical", padding: uneven }));
  assert.deepEqual(success(parseDocument(success(serializeDocument(stored)))), stored);
  const json = JSON.parse(success(serializeDocument(stored)));
  json.children[0].padding = 12;
  const reloaded = success(parseDocument(JSON.stringify(json))).children[0];
  assert.deepEqual(reloaded.type === "frame" && reloaded.padding, sides(12));

  for (const padding of [-1, { top: 1, right: 1, bottom: 1 }, { ...uneven, left: -1 }, { ...uneven, middle: 1 }, "8"]) {
    json.children[0].padding = padding;
    assert.equal(parseDocument(JSON.stringify(json)).type, "Failure", JSON.stringify(padding));
  }
});

test("自動レイアウトは辺ごとの余白で内寸・始点・内容に合わせた大きさを解く", () => {
  const row = frame({ id: "row", layoutMode: "horizontal", padding: uneven, width: 200, height: 100, alignItems: "end", children: [
    rectangle({ id: "fixed", width: 50, height: 20 }),
    rectangle({ id: "fill", width: 10, height: 20, widthConstraint: { mode: "fill" } }),
  ] });
  const resolved = resolveDocumentLayout(document(row)).children[0];
  if (resolved.type !== "frame") assert.fail("フレームではありません");
  assert.deepEqual(resolved.children.map(({ x, y, width }) => [x, y, width]), [[40, 50, 50], [90, 50, 90]]);

  const column = frame({ id: "column", layoutMode: "vertical", padding: uneven, gap: 5, widthConstraint: { mode: "hug" }, heightConstraint: { mode: "hug" }, children: [
    rectangle({ id: "a", width: 50, height: 20 }), rectangle({ id: "b", width: 30, height: 20 }),
  ] });
  const hugged = resolveDocumentLayout(document(column)).children[0];
  if (hugged.type !== "frame") assert.fail("フレームではありません");
  assert.deepEqual([hugged.width, hugged.height], [40 + 50 + 20, 10 + 20 + 5 + 20 + 30]);
  assert.deepEqual(hugged.children.map(({ x, y }) => [x, y]), [[40, 10], [40, 35]]);
});

test("フレームの余白を数値か4辺で変え、直接の値は共通余白の参照を外し、不正な値は断る", () => {
  const original: Document = { ...document(frame({ layoutMode: "vertical", paddingRef: "sp1" })), spacing: [{ id: "sp1", name: "標準", value: 8 }] };
  const separate = success(setFrameLayout(original, "frame", { padding: uneven })).children[0];
  assert.deepEqual(separate.type === "frame" && [separate.padding, separate.paddingRef], [uneven, undefined]);
  const uniform = success(setFrameLayout(original, "frame", { padding: 6 })).children[0];
  assert.deepEqual(uniform.type === "frame" && uniform.padding, sides(6));
  const same = document(frame({ layoutMode: "vertical", padding: uneven }));
  assert.equal(success(setFrameLayout(same, "frame", { padding: { ...uneven } })), same);
  for (const padding of [{ ...uneven, top: -1 }, { top: 1 }, Number.NaN]) {
    assert.equal(setFrameLayout(original, "frame", { padding: padding as never }).type, "Failure", JSON.stringify(padding));
  }
});

test("インスタンスの余白を数値か4辺で上書きし、保存では4辺が同じなら数値にする", () => {
  // 定義のルートは上書きできないので、ルートの中のフレームの余白を上書きする。
  const card = component({ id: "cp_card", node: frame({ id: "card-root", width: 200, height: 100, children: [
    frame({ id: "card", width: 200, height: 100, layoutMode: "vertical", padding: 8, children: [rectangle({ id: "body", width: 50, height: 20 })] }),
  ] }) });
  const design: Document = { ...document(instance({ id: "use", componentRef: "cp_card", width: 200, height: 100 })), components: [card] };
  const separate = success(setInstanceOverride(design, "use", "card", { padding: uneven }, overrideValueIssues));
  const root = resolveDocumentLayout(resolveDocumentInstances(separate)).children[0];
  const resolved = root.type === "frame" ? root.children[0] : undefined;
  if (resolved?.type !== "frame") assert.fail("インスタンスを解決できません");
  assert.deepEqual(resolved.children.map(({ x, y }) => [x, y]), [[40, 10]]);

  const uniform = success(setInstanceOverride(design, "use", "card", { padding: 4 }, overrideValueIssues));
  const node = uniform.children[0];
  assert.deepEqual(node.type === "instance" && node.overrides.card, { padding: sides(4) });
  assert.deepEqual(JSON.parse(success(serializeDocument(uniform))).children[0].overrides, { card: { padding: 4 } });
  assert.deepEqual(JSON.parse(success(serializeDocument(separate))).children[0].overrides, { card: { padding: uneven } });
  assert.deepEqual(success(parseDocument(success(serializeDocument(separate)))), separate);
  assert.equal(setInstanceOverride(design, "use", "card", { padding: { ...uneven, right: -1 } }, overrideValueIssues).type, "Failure");
});

test("MCP でも余白を数値か4辺で指定でき、要素の情報は4辺が同じなら数値で返す", () => {
  let current: Document = { ...document(frame({ id: "a", layoutMode: "vertical" })), components: [component({ id: "cp_card", node: frame({ id: "card-root", children: [frame({ id: "card", layoutMode: "vertical" })] }) })] };
  current = { ...current, children: [...current.children, instance({ id: "use", componentRef: "cp_card" })] };
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; } });
  const padding = (id: string) => { const result = dispatchAgentRequest(api, "get_element", { id }); return result.ok ? (result.data as { padding?: unknown }).padding : undefined; };

  assert.equal(dispatchAgentRequest(api, "set_frame_layout", { id: "a", padding: uneven }).ok, true);
  assert.deepEqual(padding("a"), uneven);
  assert.equal(dispatchAgentRequest(api, "set_frame_layout", { id: "a", padding: 12 }).ok, true);
  assert.equal(padding("a"), 12);
  assert.equal(dispatchAgentRequest(api, "set_frame_layout", { id: "a", padding: { top: 1 } }).ok, false);

  assert.equal(dispatchAgentRequest(api, "set_instance_override", { id: "use", childId: "card", override: { padding: 6 } }).ok, true);
  const element = dispatchAgentRequest(api, "get_element", { id: "use" });
  assert.deepEqual(element.ok && (element.data as { overrides: unknown }).overrides, { card: { padding: 6 } });
});

test("余白は1つの欄でまとめて入力し、辺ごとに違うときは「混在」と4辺を出す", () => {
  const uniform = renderToStaticMarkup(<FrameLayoutEditor node={frame({ layoutMode: "vertical", padding: 24 })} onChange={() => {}} />);
  assert.match(uniform, /aria-label="4辺を別々に入力"[^>]*aria-pressed="false"|aria-pressed="false"[^>]*aria-label="4辺を別々に入力"/);
  assert.doesNotMatch(uniform, /上の余白/);
  const separate = renderToStaticMarkup(<FrameLayoutEditor node={frame({ layoutMode: "vertical", padding: uneven })} onChange={() => {}} />);
  assert.match(separate, /placeholder="混在"/);
  for (const [label, value] of [["上", 10], ["下", 30], ["左", 40], ["右", 20]] as const) {
    assert.match(separate, new RegExp(`aria-label="${label}の余白"[^>]*value="${value}"`));
  }
});
