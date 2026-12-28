import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { internalNodeAttributes } from "../src/persistence/format.ts";
import { OVERRIDE_EXCLUDED_KEYS } from "../src/document/overridePath.ts";
import { overrideSummary } from "../src/pages/editor/components/molecules/InstanceOverrides/InstanceOverrides.tsx";
import { VARIABLE_TARGETS } from "../src/document/types.ts";
import type { DocumentNode, InstanceOverride } from "../src/document/types.ts";
import { ellipse, frame, icon, image, instance, path, rectangle, text } from "./support/factories.ts";
import { Inspector, type OverrideEditing } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";

const NODES = [frame({ layoutMode: "vertical" }), rectangle({ style: { stroke: { color: "#000000", width: 1 } } }), ellipse(), path(), text(), image(), icon(), instance()];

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

const noOp = () => {};
const handlers = { onRename: noOp, onGeometry: noOp, onRotation: noOp, onOpacity: noOp, onShadows: noOp, onBlur: noOp, onMask: noOp,
  onTextContent: noOp, onTextStyle: noOp, onTextMarkRange: noOp, onShapeStyle: noOp, onFrameStyle: noOp, onFrameLayout: noOp,
  onSizeConstraint: noOp, onImageStyle: noOp, onImageStylePreview: noOp, onPreviewEnd: noOp, onPath: noOp, onDuplicate: noOp, onDelete: noOp, onReorder: noOp, onExportFrame: noOp,
  onCopyId: noOp, onOpenAnimation: noOp, onAddAnimation: noOp, isExporting: false, onCreateComponent: noOp, onGoToDefinition: noOp, onSetOverride: noOp, onDetach: noOp,
  onLayoutPositioning: noOp, onFlip: noOp, onAnnotation: noOp, onFrameTheme: noOp, themes: ["ライト"] };
const visibleText = (markup: string) => [...markup.matchAll(/(?:>|aria-label="|placeholder=")([^<>"]+)/g)].map(([, value]) => value);

test("上書きの一覧の名前は、上書きの状態のプロパティに出る名前と一致する", () => {
  // 欄を持たない属性：名前は見出しに、表示は「要素の表示」に出し、アイコン集は1つしかなく、組み合わせは定義があるときだけ出す。本文の欄には見出しがない。
  const withoutField = ["name", "visible", "library", "variant", "content", "marks"];
  for (const plain of NODES) {
    const node = { ...plain, blur: 2, shadows: [{ kind: "outer", color: "#000000", offsetX: 0, offsetY: 0, blur: 1, spread: 0 }] } as DocumentNode;
    const editing: OverrideEditing = { instanceName: "Inst", node, override: {}, inAutoLayout: true, onBack: noOp, onResetAll: noOp, onReset: noOp };
    const shown = visibleText(renderToStaticMarkup(<Inspector {...handlers} selected={instance()} override={editing} />));
    for (const [attribute, override] of singleOverrides(node)) {
      if (withoutField.includes(attribute) || attribute.startsWith("variableRefs.")) continue;
      const [label] = overrideSummary(override, node.type);
      // 「点を編集」「絶対位置（並びから外す）」のように、名前に続けて補足を添える欄もある。
      assert.ok(shown.some((value) => value.startsWith(label)), `${node.type} の ${attribute}: ${label}`);
    }
  }
});
