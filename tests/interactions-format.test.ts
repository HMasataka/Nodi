import assert from "node:assert/strict";
import { test } from "vitest";

import { nodeOf } from "./support/factories.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { commit, createHistory, undo } from "../src/document/history.ts";
import { component, document, failure, frame, instance, rectangle, success } from "./support/factories.ts";
import { deleteNode, detachInstance, findNode, removeComponentVariant, resetInstanceOverride, setInstanceOverride, updateComponentProperty } from "../src/document/commands/index.ts";
import type { Document, DocumentNode, InstanceOverride, Interactions } from "../src/document/types.ts";
import { overrideValueIssues, parseDocument, serializeDocument } from "../src/persistence/format.ts";

const state = (value: string) => ({ type: "variant" as const, values: { 状態: value } });
const go = (frameId: string) => ({ type: "navigate" as const, frameId });

/** ログインとホームの2画面。ログインには、ルートと中の印に指定を付けたボタンのインスタンスを置く。 */
function design(): Document {
  const button = component({ id: "button", properties: [{ name: "状態", values: ["通常", "強調"] }],
    node: frame({ id: "button-root", interactions: { hover: state("強調"), click: go("home") }, children: [rectangle({ id: "mark", interactions: { click: state("強調") } })] }),
    variants: [{ values: { 状態: "通常" }, overrides: {} }, { values: { 状態: "強調" }, overrides: { mark: { interactions: { click: state("通常") } } } }] });
  return { ...document(
    frame({ id: "login", children: [
      instance({ id: "plain", componentRef: "button" }),
      instance({ id: "custom", componentRef: "button", interactions: { click: go("help") }, overrides: { mark: { interactions: { click: go("help") } } } }),
    ] }),
    frame({ id: "home", children: [rectangle({ id: "back", interactions: { click: { type: "back" } } })] }), frame({ id: "help" }),
  ), components: [button] };
}

const interactionsOf = (doc: Document, id: string) => findNode(doc, id)?.interactions;
const edit = (doc: Document, edited: Document) => commit(createHistory(doc), edited);

test("操作の指定は保存・再読込で保たれ、指定がなければ書かない", () => {
  const original = design();
  const saved = success(serializeDocument(original));
  assert.deepEqual(success(parseDocument(saved)), original);
  assert.equal(success(serializeDocument(document(rectangle()))).includes("interactions"), false);
});

test("存在しない行き先・組み合わせと、付けられない場所の指定を、読み込みと保存で拒否する", () => {
  const button = design().components[0];
  const invalid: [string, DocumentNode, RegExp][] = [
    ["ないフレーム", rectangle({ interactions: { click: go("missing") } }), /行き先のフレームが見つかりません/],
    ["定義の中のフレーム", rectangle({ interactions: { click: go("button-root") } }), /行き先のフレームが見つかりません/],
    ["フレームではない要素", rectangle({ id: "self", interactions: { click: go("self") } }), /行き先のフレームが見つかりません/],
    ["ない組み合わせ", instance({ componentRef: "button", interactions: { hover: state("なし") } }), /組み合わせが見つかりません/],
    ["コンポーネントの外", rectangle({ interactions: { hover: state("強調") } }), /状態を切り替えられるのは/],
    ["インスタンス以外の none", rectangle({ interactions: { click: { type: "none" } } }), /none はインスタンスにだけ/],
    ["ホバーでの画面の切り替え", rectangle({ interactions: { hover: { type: "back" } } as unknown as Interactions }), /./],
    ["空の指定", rectangle({ interactions: {} }), /きっかけを1つ以上/],
    ["上書きのないフレーム", instance({ componentRef: "button", overrides: { mark: { interactions: { click: go("missing") } } } }), /行き先のフレームが見つかりません/],
  ];
  for (const [label, node, message] of invalid) {
    const wire = JSON.parse(success(serializeDocument(design())));
    const { id, name, type, x, y, width, height } = node;
    const body = node.type === "instance" ? { componentRef: "button", overrides: node.overrides } : { style: { fill: "#000000" } };
    wire.children.push({ id: `${id}-added`, name, type, x, y, width, height, ...body, interactions: node.interactions });
    const reasons = (issues: readonly { message: string }[]) => issues.map((issue) => issue.message).join("\n");
    assert.match(reasons(failure(parseDocument(JSON.stringify(wire)))), message, `${label}（読み込み）`);
    assert.match(reasons(failure(serializeDocument({ ...document(node), components: [{ ...button, node: frame({ id: "button-root", children: [rectangle({ id: "mark" })] }), variants: button.variants!.map((variant) => ({ ...variant, overrides: {} })) }] }))), message, `${label}（保存）`);
  }
});

test("インスタンスは、きっかけごとに定義の指定を上書き・打ち消しできる", () => {
  const original = design();
  const shown = (doc: Document, id: string) => nodeOf(findNode(resolveDocumentInstances(doc), id), "frame");
  assert.deepEqual(shown(original, "plain").interactions, { hover: state("強調"), click: go("home") });
  assert.deepEqual(shown(original, "custom").interactions, { hover: state("強調"), click: go("help") });
  assert.deepEqual(shown(original, "custom").children[0].interactions, { click: go("help") });
  const override = (patch: InstanceOverride) => setInstanceOverride(original, "plain", "mark", patch, overrideValueIssues);
  const removed = success(override({ interactions: { click: null } }));
  assert.equal(shown(removed, "plain").children[0].interactions, undefined);
  assert.deepEqual(success(parseDocument(success(serializeDocument(removed)))), removed);
  assert.deepEqual(success(resetInstanceOverride(removed, "plain", "mark", overrideValueIssues, ["interactions.click"])), original);
  assert.match(failure(override({ interactions: { click: go("missing") } })).message, /行き先のフレームが見つかりません/);
  assert.match(failure(override({ interactions: { hover: state("なし") } })).message, /組み合わせが見つかりません/);
});

test("行き先のフレームを消すと、それを指す指定だけが上書きの中も含めて外れ、Undo で両方戻る", () => {
  const original = design();
  const history = edit(original, success(deleteNode(original, "help")));
  assert.equal(interactionsOf(history.present, "custom"), undefined);
  assert.deepEqual(nodeOf(findNode(history.present, "custom"), "instance").overrides, {});
  assert.deepEqual(history.present.components, original.components);
  assert.equal(serializeDocument(history.present).type, "Success");
  assert.equal(undo(history).present, original);
});

test("組み合わせを外すとそれを指す指定も外れ、名前を変えると付け替わる", () => {
  const original = design();
  const removed = edit(original, success(removeComponentVariant(original, "button", { 状態: "強調" }))).present;
  const root = nodeOf(removed.components[0].node, "frame");
  assert.deepEqual([root.interactions, root.children[0].interactions], [{ click: go("home") }, undefined]);
  const renamed = success(updateComponentProperty(original, "button", "状態", { name: "見た目", renames: { 強調: "目立つ" } }));
  const values = { type: "variant", values: { 見た目: "目立つ" } };
  assert.deepEqual(renamed.components[0].node.interactions, { hover: values, click: go("home") });
  assert.deepEqual(renamed.components[0].variants![1].overrides.mark, { interactions: { click: { type: "variant", values: { 見た目: "通常" } } } });
  assert.equal(serializeDocument(renamed).type, "Success");
});

test("インスタンスを切り離すと、切り替える状態のない指定だけが外れる", () => {
  const original = design();
  const { document: detached, node } = success(detachInstance(original, "plain"));
  const shown = nodeOf(findNode(edit(original, detached).present, node.id), "frame");
  assert.deepEqual([shown.interactions, shown.children[0].interactions], [{ click: go("home") }, undefined]);
});
