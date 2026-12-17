import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { createAgentApi } from "../src/agent/api.ts";
import { createHistory } from "../src/document/history.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import type { Document } from "../src/document/types.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { instanceChildGeometry } from "../src/document/geometry.ts";
import { overrideTargetOf } from "../src/pages/editor/components/molecules/InstanceOverrides/InstanceOverrides.tsx";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { resolveDocumentLayout } from "../src/document/layout.ts";
import { component, document, frame, instance, rectangle, text } from "./support/factories.ts";
import { definitionValue, OverrideEditor } from "../src/pages/editor/components/molecules/InstanceOverrides/OverrideEditor.tsx";

const noOp = () => {};
const card = component({ id: "cp", node: frame({ id: "root", name: "Card", width: 300, height: 200, children: [
  rectangle({ id: "cover", name: "Cover", x: 24, y: 24, width: 252, height: 100 }),
  text({ id: "title", name: "Title", x: 24, y: 140, width: 252, height: 32, content: "Quiet objects", style: { fontSize: 22, color: "#222222" } }),
] }) });

function design(overrides = {}): Document {
  return { ...document(instance({ id: "first", componentRef: "cp", x: 0, y: 0, width: 300, height: 200 }),
    instance({ id: "second", componentRef: "cp", x: 400, y: 50, width: 300, height: 200, overrides })), components: [card] };
}

test("上書きの画面は、要素の種類で上書きできる属性だけを普段のプロパティと同じ節で並べる", () => {
  const target = overrideTargetOf(card.node, [card], "title")!;
  const markup = renderToStaticMarkup(<OverrideEditor target={target} override={{ content: "Everyday forms", style: { color: "#ff0000" } }} onSet={noOp} onReset={noOp} />);
  const sections = [...markup.matchAll(/aria-labelledby="override-([a-z]+)"/g)].map(([, id]) => id);
  assert.deepEqual(sections, ["annotation", "content", "text", "color", "size"]);
  const shape = renderToStaticMarkup(<OverrideEditor target={overrideTargetOf(card.node, [card], "cover")!} onSet={noOp} onReset={noOp} />);
  assert.deepEqual([...shape.matchAll(/aria-labelledby="override-([a-z]+)"/g)].map(([, id]) => id), ["annotation", "fill", "stroke", "corners", "size"]);
});

test("上書きした属性は濃く出して右に戻すを置き、上書きしていない属性は定義の値を薄く出す", () => {
  const target = overrideTargetOf(card.node, [card], "title")!;
  const markup = renderToStaticMarkup(<OverrideEditor target={target} override={{ content: "Everyday forms" }} onSet={noOp} onReset={noOp} />);
  assert.match(markup, /<div class="override-field is-overridden">.*?value="Everyday forms".*?aria-label="文言の上書きを戻す"/);
  assert.match(markup, /<div class="override-field is-definition">.*?value="22"/);
  assert.equal(markup.match(/aria-label="[^"]*の上書きを戻す"/g)?.length, 1, "上書きした属性にだけ戻すを置く");
  assert.equal(definitionValue(target, "fontSize"), 22);
  assert.equal(definitionValue({ ...target, inner: { style: { fontSize: 30 } } }, "fontSize"), 30, "入れ子のインスタンスから受けた値を定義の値として出す");
});

test("インスタンスのプロパティで上書きの画面を開くと、見出しで戻れ、右端で要素の上書きをすべて戻せる", () => {
  const selected = design({ title: { content: "Everyday forms" } }).children[1];
  const markup = renderToStaticMarkup(<Inspector selected={selected} componentName="Card" componentNode={card.node} components={[card]} overrideKey="title"
    onRename={noOp} onGeometry={noOp} onRotation={noOp} onOpacity={noOp} onShadows={noOp} onBlur={noOp} onMask={noOp} onTextContent={noOp}
    onTextStyle={noOp} onTextMarkRange={noOp} onShapeStyle={noOp} onFrameStyle={noOp} onFrameLayout={noOp} onSizeConstraint={noOp}
    onImageStyle={noOp} onPath={noOp} onDuplicate={noOp} onDelete={noOp} onReorder={noOp} onExportFrame={noOp} onCopyId={noOp} onOpenAnimation={noOp}
    onAddAnimation={noOp} isExporting={false} onCreateComponent={noOp} onGoToDefinition={noOp} onSetOverride={noOp} onResetOverride={noOp} onDetach={noOp} />);
  assert.match(markup, /class="sub-screen-back"><svg[^]*?<span>Title<\/span><\/button><button type="button" class="icon-button" aria-label="Titleの上書きをすべて戻す"/);
  assert.doesNotMatch(markup, /inspector-geometry/, "上書きの画面はプロパティの見出しの下を置き換える");
});

test("属性のパスを指定して上書きを外すと、ほかの属性の上書きは残る（MCP の paths）", () => {
  let current = design({ title: { content: "Everyday forms", style: { color: "#ff0000" } } });
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; } });
  assert.equal(dispatchAgentRequest(api, "reset_instance_override", { id: "second", childId: "title", paths: ["style.color"] }).ok, true);
  const second = current.children[1];
  assert.deepEqual(second.type === "instance" ? second.overrides : undefined, { title: { content: "Everyday forms" } });
  assert.equal(dispatchAgentRequest(api, "reset_instance_override", { id: "second", childId: "title", paths: ["style.fontSize"] }).ok, false);
});

test("インスタンスの中の要素の範囲を、そのインスタンスの中から探す（同じ定義の別のインスタンスと混ぜない）", () => {
  const resolved = resolveDocumentLayout(resolveDocumentInstances(design()));
  assert.deepEqual(instanceChildGeometry(resolved, "second", "title"), { x: 424, y: 190, width: 252, height: 32 });
  assert.deepEqual(instanceChildGeometry(resolved, "first", "title"), { x: 24, y: 140, width: 252, height: 32 });
  assert.equal(instanceChildGeometry(resolved, "second", "missing"), null);
});
