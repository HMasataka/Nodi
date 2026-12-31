import assert from "node:assert/strict";
import { test } from "vitest";

import { collectNodes } from "../src/document/documentNodes.ts";
import { overriddenElement } from "../src/pages/editor/selectionDetails.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { component, document, frame, instance, rectangle, success, text } from "./support/factories.ts";
import { detachInstance, setInstanceOverride } from "../src/document/commands/index.ts";
import type { Document, DocumentNode, InstanceOverride } from "../src/document/types.ts";
import { overrideValueIssues, serializeDocument } from "../src/persistence/format.ts";

const OVERRIDES = {
  shape: [
    { style: { stroke: null } }, { style: { stroke: { width: 3 } } }, { style: { stroke: { color: "#00ff00" } } }, { style: { stroke: { dash: [4, 2] } } }, { style: { stroke: { color: "#ff0000", width: 2 } } },
    { style: { border: { top: { color: "#000000", width: 1 } } } }, { style: { cornerRadii: { topLeft: 4, topRight: 4, bottomRight: 4, bottomLeft: 4 } } },
    { variableRefs: { strokeWidth: "size" } }, { variableRefs: { cornerRadius: "size" } },
  ],
  label: [
    { content: "hi" }, { content: "とても長い見出し" }, { marks: [{ start: 0, end: 5, fontWeight: 700 }] }, { marks: [] },
    { style: { fontSize: 30 } }, { variableRefs: { fontSize: "size" } }, { style: { maxLines: 2 } },
  ],
  box: [
    { layoutMode: "grid" }, { layoutMode: "none" }, { layoutMode: "horizontal", layoutWrap: true }, { widthConstraint: { mode: "hug" } }, { rowGap: 4 },
    { gap: 3 }, { gapRef: "space" }, { padding: { top: 1, right: 1, bottom: 1, left: 1 } }, { paddingRef: "space" },
  ],
} as unknown as Record<string, InstanceOverride[]>;

const card = component({ id: "card", node: frame({ id: "card-root", children: [
  rectangle({ id: "shape", style: { stroke: { color: "#123456", width: 1 } } }), text({ id: "label", content: "hello" }), frame({ id: "box", layoutMode: "vertical" }),
] }) });

/** `inner` を組み合わせの差分か、内側のインスタンスの上書きに、`outer` を外側のインスタンスの上書きに持つ文書。 */
function layered(kind: "variant" | "nested", key: string, inner: InstanceOverride, outer: InstanceOverride): { design: Document; path: string } {
  const values = { 状態: "選択" };
  const definition = kind === "variant" ? { ...card, properties: [{ name: "状態", values: ["選択"] }], variants: [{ values, overrides: { [key]: inner } }] } : card;
  const outside = component({ id: "outside", node: frame({ id: "outside-root", children: [instance({ id: "use", componentRef: "card", overrides: { [key]: inner } })] }) });
  const path = kind === "variant" ? key : `use/${key}`;
  const placed = instance({ id: "placed", componentRef: kind === "variant" ? "card" : "outside", overrides: { [path]: outer }, ...(kind === "variant" ? { variant: values } : {}) });
  return { path, design: { ...document(placed), components: kind === "variant" ? [definition] : [card, outside], spacing: [{ id: "space", name: "余白", value: 8 }], variables: [{ id: "size", name: "大きさ", type: "number", value: 6 }] } };
}

function drawn(design: Document, key: string): DocumentNode {
  return collectNodes(resolveDocumentInstances(design).children).find((node) => node.id === key)!;
}

function shownInInspector(design: Document, path: string): DocumentNode {
  const [placed] = design.children;
  assert.ok(placed.type === "instance");
  return overriddenElement(design.components, placed, design.components.find((item) => item.id === placed.componentRef)!, path)!.node;
}

test("別々に正しい上書きは、重ねても正しく、編集欄にも描画と同じ値が出て、切り離しても保存できる", () => {
  for (const kind of ["variant", "nested"] as const) for (const [key, overrides] of Object.entries(OVERRIDES)) for (const inner of overrides) for (const outer of overrides) {
    const label = `${kind}: ${JSON.stringify(inner)} + ${JSON.stringify(outer)}`;
    const { design, path } = layered(kind, key, inner, outer);
    success(serializeDocument(design));
    const { id: _id, ...node } = drawn(design, key);
    const { id: _shownId, ...shown } = shownInInspector(design, path);
    assert.deepEqual(shown, node, label);
    assert.equal(serializeDocument(success(detachInstance(design, "placed")).document).type, "Success", label);
  }
});

test("外側で値を上書きしたら、内側の上書きにある変数と共通余白の参照は使わない", () => {
  const [stroke, gap] = [
    drawn(layered("nested", "shape", { variableRefs: { strokeWidth: "size" } }, { style: { stroke: { width: 3 } } }).design, "shape"),
    drawn(layered("nested", "box", { gapRef: "space" }, { gap: 3 }).design, "box"),
  ];
  assert.ok(stroke.type === "rectangle" && gap.type === "frame");
  assert.deepEqual([stroke.style.stroke?.width, stroke.variableRefs, gap.gap, gap.gapRef], [3, undefined, 3, undefined]);
});

test("重ねた本文に合わない装飾範囲だけを外す", () => {
  const marks = [{ start: 0, end: 5, fontWeight: 700 }];
  const marksOf = (inner: unknown, outer: unknown) => {
    const node = drawn(layered("nested", "label", inner as InstanceOverride, outer as InstanceOverride).design, "label");
    return node.type === "text" ? node.marks : assert.fail();
  };
  assert.equal(marksOf({ content: "hi" }, { marks }), undefined);
  assert.equal(marksOf({ marks }, { content: "hi" }), undefined);
  assert.deepEqual(marksOf({ marks }, { content: "hello world" }), marks);
});

test("同じ上書きに合わない装飾範囲を足すのは、外さずにエラーにする", () => {
  const { design } = layered("variant", "label", { content: "hi" }, { content: "hi" });
  const marks = [{ start: 0, end: 5, fontWeight: 700 }];
  assert.equal(setInstanceOverride(design, "placed", "label", { marks } as unknown as InstanceOverride, overrideValueIssues).type, "Failure");
});
