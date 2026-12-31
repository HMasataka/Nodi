import assert from "node:assert/strict";
import { canBlurBackdrop } from "../src/document/backdrop.ts";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { internalNodeAttributes } from "../src/persistence/format.ts";
import { OVERRIDE_EXCLUDED_KEYS } from "../src/document/overridePath.ts";
import type { OverrideEditing } from "../src/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { overrideSummary } from "../src/pages/editor/components/molecules/InstanceOverrides/InstanceOverrides.tsx";
import { VARIABLE_TARGETS } from "../src/document/types.ts";
import type { DocumentNode, InstanceOverride } from "../src/document/types.ts";
import { ellipse, frame, icon, image, instance, path, rectangle, text } from "./support/factories.ts";
import { inspectorHandlers, noOperation } from "./support/handlers.ts";

const NODES = [frame({ layoutMode: "horizontal", layoutWrap: true }), frame({ layoutMode: "grid" }), rectangle({ style: { stroke: { color: "#000000", width: 1 } } }), ellipse(), path(), text({ style: { maxLines: 2, fontFeatures: ["tnum"] } }), image(), icon(), instance()];

/** その要素で上書きできる属性を1つずつ持つ上書き。 */
function singleOverrides(node: DocumentNode): [string, InstanceOverride][] {
  const keys = internalNodeAttributes()[node.type].filter((key) => !OVERRIDE_EXCLUDED_KEYS[node.type].includes(key));
  return keys.flatMap((key): [string, InstanceOverride][] => {
    if (key === "style" && "style" in node) return Object.entries(node.style).map(([name, value]) => [`style.${name}`, { style: { [name]: value } }]);
    if (key === "variableRefs") return VARIABLE_TARGETS.map((target) => [`variableRefs.${target}`, { variableRefs: { [target]: "v" } }]);
    return [[key, { [key]: (node as unknown as Record<string, unknown>)[key] ?? null }]];
  });
}

test("上書きできるすべての属性に、内部の名前ではない表示名を出す", () => {
  for (const node of NODES) {
    for (const [attribute, override] of singleOverrides(node)) {
      // 表示は「要素の表示」で扱うので、上書きの一覧には出さない。
      if (attribute === "visible") continue;
      const [label, ...rest] = overrideSummary(override, node.type);
      assert.deepEqual(rest, [], attribute);
      assert.match(label, /^([XYWH]|[^A-Za-z.]+)$/, `${node.type} の ${attribute}`);
    }
  }
});

const handlers = { ...inspectorHandlers, onLayoutPositioning: noOperation, onFlip: noOperation, onAnnotation: noOperation, onInteractions: noOperation, onFrameTheme: noOperation, onApplyTextStyle: noOperation, themes: ["ライト"] };
const visibleText = (markup: string) => [...markup.matchAll(/(?:>|aria-label="|placeholder=")([^<>"]+)/g)].map(([, value]) => value);

test("上書きの一覧の名前は、上書きの状態のプロパティに出る名前と一致する", () => {
  // 欄を持たない属性：名前は見出しに、表示は「要素の表示」に出し、アイコン集は1つしかなく、組み合わせは定義があるときだけ出す。本文の欄には見出しがない。
  const withoutField = ["name", "visible", "library", "variant", "content", "marks"];
  // 並べ方ごとに出る欄が違うフレームは、どれかの並べ方で出ていればよい。
  const shownByType = new Map<string, string[]>();
  const decorated = NODES.map((plain) => ({ ...plain, blur: 2, ...(canBlurBackdrop(plain) ? { backdropBlur: 3 } : {}), grain: { size: 1, amount: 0.2 }, shadows: [{ kind: "outer", color: "#000000", offsetX: 0, offsetY: 0, blur: 1, spread: 0 }] }) as DocumentNode);
  for (const node of decorated) {
    const editing: OverrideEditing = { instanceName: "Inst", node, override: {}, inAutoLayout: true, onBack: noOperation, onResetAll: noOperation, onReset: noOperation };
    const shown = visibleText(renderToStaticMarkup(<Inspector {...handlers} selected={instance()} override={editing} />));
    shownByType.set(node.type, [...(shownByType.get(node.type) ?? []), ...shown]);
  }
  for (const node of decorated) {
    const shown = shownByType.get(node.type)!;
    for (const [attribute, override] of singleOverrides(node)) {
      if (withoutField.includes(attribute) || attribute.startsWith("variableRefs.")) continue;
      const [label] = overrideSummary(override, node.type);
      // 「点を編集」「絶対位置（並びから外す）」のように、名前に続けて補足を添える欄もある。
      assert.ok(shown.some((value) => value.startsWith(label)), `${node.type} の ${attribute}: ${label}`);
    }
  }
});
