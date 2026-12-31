import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { ColorField } from "../src/pages/editor/components/molecules/ColorField/ColorField.tsx";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { noOperation } from "./support/handlers.ts";
import { overrideValueIssues } from "../src/persistence/format.ts";
import { PaletteContext } from "../src/pages/editor/colorContext.ts";
import { resolveForScreen } from "../src/rendering/resolveForScreen.ts";
import { VariableBinding } from "../src/pages/editor/components/molecules/VariableBinding/VariableBinding.tsx";
import { agentEditor, responseData } from "./support/agentEditor.ts";
import { bindVariable, removePaletteColor, removeVariable, renamePaletteColor, setInstanceOverride, setNodeStyle, setNumberVariable } from "../src/document/commands/index.ts";
import { commit, createHistory, undo } from "../src/document/history.ts";
import { component, document, failure, frame, instance, paletteColor, rectangle, success } from "./support/factories.ts";
import type { Document, InstanceOverride, NumberVariable, PaletteColor } from "../src/document/types.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

const ref = { type: "palette" as const, id: "pc1" };
const color = paletteColor({ id: "pc1", name: "カード背景", color: "#ffffff", themes: { dark: "#111111" } });
const radius: NumberVariable = { id: "vr1", name: "角丸", type: "number", value: 12, themes: { dark: 4 } };

/** 明暗のフレームに同じコンポーネントを置き、定義の塗りと角丸が色と変数を参照する文書。 */
function design(): Document {
  const card = component({ id: "card", node: frame({ id: "card-root", style: { fill: ref }, variableRefs: { cornerRadius: "vr1" } }) });
  const screen = (id: string, theme: string) => frame({ id, theme, children: [instance({ id: `${id}-card`, componentRef: "card" }), rectangle({ id: `${id}-box`, style: { fill: ref } })] });
  return { ...document(screen("day", "light"), screen("night", "dark"), rectangle({ id: "plain" })), themes: ["light", "dark"], palette: [color], variables: [radius], components: [card] };
}

test("使用中の色と変数を削除しても、明暗のフレームとコンポーネントの見た目は変わらず、保存・再読込と Undo で保たれる", () => {
  const original = { ...design() };
  const removed = success(removeVariable(success(removePaletteColor(original, "pc1")), "vr1"));
  assert.deepEqual([removed.palette, removed.variables], [[{ ...color, deleted: true }], [{ ...radius, deleted: true }]]);
  assert.deepEqual(resolveForScreen(removed).children, resolveForScreen(original).children);
  assert.deepEqual(success(parseDocument(success(serializeDocument(removed)))), removed);
  assert.equal(undo(commit(createHistory(original), removed)).present, original);
});

test("削除済みの色と変数は、変更も新しい参照も断り、すでに参照している要素のほかの編集は受け付ける", () => {
  const removed = success(removeVariable(success(removePaletteColor(design(), "pc1")), "vr1"));
  for (const result of [removePaletteColor(removed, "pc1"), renamePaletteColor(removed, "pc1", "別名"), setNumberVariable(removed, "vr1", 1), removeVariable(removed, "vr1")]) {
    assert.match(failure(result).message, /見つかりません/);
  }
  assert.match(failure(setNodeStyle(removed, "plain", { fill: ref })).message, /削除済みのパレット色は参照できません/);
  assert.match(failure(bindVariable(removed, "plain", "cornerRadius", "vr1")).message, /削除済みの変数は参照できません/);
  const override = (patch: InstanceOverride) => setInstanceOverride({ ...removed, components: [...removed.components, component({ id: "other", node: frame({ id: "other-root", children: [rectangle({ id: "inner" })] }) })],
    children: [...removed.children, instance({ id: "use", componentRef: "other" })] }, "use", "inner", patch, overrideValueIssues);
  assert.match(failure(override({ style: { fill: ref } })).message, /削除済みのパレット色/);
  assert.match(failure(override({ variableRefs: { cornerRadius: "vr1" } })).message, /削除済みの変数/);
  const box = success(setNodeStyle(removed, "day-box", { fill: ref, stroke: { color: ref, width: 2 } }));
  assert.equal(serializeDocument(box).type, "Success");
});

test("どこからも使われなくなった削除済みの色は、その編集で文書から消え、MCP の一覧にも残らない", () => {
  const editor = agentEditor({ ...document(rectangle({ style: { fill: ref } })), themes: ["light", "dark"], palette: [color] });
  const list = () => responseData<PaletteColor[]>(dispatchAgentRequest(editor.api, "list_palette", {}));
  assert.equal(dispatchAgentRequest(editor.api, "remove_palette_color", { id: "pc1" }).ok, true);
  assert.deepEqual(list(), [{ ...color, deleted: true }]);
  assert.equal(dispatchAgentRequest(editor.api, "set_shape_style", { id: "rectangle", fill: "#000000" }).ok, true);
  assert.deepEqual(list(), []);
});

test("使っている欄では「削除済み」と示し、ほかの欄の選択肢には出さない", () => {
  const field = (value: string | typeof ref) => renderToStaticMarkup(<PaletteContext.Provider value={[{ ...color, deleted: true }]}>
    <ColorField label="塗り" value={value} fallback="#000000" onChange={noOperation} /></PaletteContext.Provider>);
  assert.match(field(ref), /<option value="pc1" selected="">削除済み<\/option>/);
  assert.doesNotMatch(field("#000000"), /pc1/);
  const binding = (boundId?: string) => renderToStaticMarkup(<VariableBinding label="角丸" type="number" variables={[{ ...radius, deleted: true }]} boundId={boundId} onBind={noOperation}><input /></VariableBinding>);
  assert.match(binding("vr1"), /variable-chip-name">削除済み</);
  assert.equal(binding(), "<input/>");
});
