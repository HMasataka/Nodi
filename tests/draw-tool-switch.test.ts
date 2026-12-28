import assert from "node:assert/strict";
import { test } from "vitest";
import { type PointerEvent, useState } from "react";

import type { DrawTool } from "../src/pages/editor/types.ts";
import { renderHook } from "./support/renderHook.tsx";
import { resolveForScreen } from "../src/rendering/resolveForScreen.ts";
import { useCanvasInteraction } from "../src/pages/editor/hooks/useCanvasInteraction.ts";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";

const SHAPE_TOOLS: DrawTool[] = ["frame", "rectangle", "ellipse", "text", "note"];
const TOOLS: DrawTool[] = ["select", "path", ...SHAPE_TOOLS];

// フックが触る DOM は、キー操作の登録と文字を測る canvas だけ。
Object.assign(globalThis, { Element: class {}, document: { addEventListener() {}, removeEventListener() {}, createElement: () => ({ getContext: () => null }) } });

/** 矩形を 1 つ足した（元に戻せる）文書のキャンバス。 */
async function canvas() {
  const hook = await renderHook(() => {
    const session = useEditorDocument();
    const drawToolState = useState<DrawTool>("select");
    const resolved = resolveForScreen(session.state.design);
    return { session, interaction: useCanvasInteraction(session, drawToolState, { resolved, shown: resolved }) };
  });
  hook.current.interaction.viewport.viewportRef.current = { getBoundingClientRect: () => ({ left: 0, top: 0 }) } as HTMLElement;
  await hook.act(() => hook.current.session.agentApi.add({ type: "rectangle", x: 0, y: 0, width: 10, height: 10 }));
  const pointer = (x: number, y: number) => ({ button: 0, pointerId: 1, clientX: x, clientY: y, target: null, currentTarget: { setPointerCapture() {} },
    preventDefault() {}, stopPropagation() {} }) as unknown as PointerEvent<HTMLDivElement>;
  return {
    get interaction() { return hook.current.interaction; },
    get session() { return hook.current.session; },
    pick: (tool: DrawTool) => hook.act(() => hook.current.interaction.setDrawTool(tool)),
    press: (x: number, y: number) => hook.act(() => hook.current.interaction.handlers.onWorldPointerDown(pointer(x, y))),
    release: (x: number, y: number) => hook.act(() => hook.current.interaction.handlers.onWorldPointerUp(pointer(x, y))),
    act: hook.act,
  };
}

test("図形を描いている途中でほかのツールに切り替えると、どのツールでも描きかけを取り消す", async () => {
  const editor = await canvas();
  for (const from of SHAPE_TOOLS) for (const to of TOOLS.filter((tool) => tool !== from)) {
    await editor.pick(from);
    await editor.press(20, 20);
    assert.equal(editor.interaction.preview.drawing?.tool, from);
    await editor.pick(to);
    assert.equal(editor.interaction.preview.drawing, null, `${from} から ${to}`);
    await editor.release(80, 80);
    assert.equal(editor.session.state.design.children.length, 1, `${from} から ${to} へ切り替えたあとは、離しても要素を足さない`);
  }
});

test("ペンで描いている途中でほかのツールに切り替えると、描きかけを取り消す", async () => {
  const editor = await canvas();
  for (const to of TOOLS.filter((tool) => tool !== "path")) {
    await editor.pick("path");
    await editor.press(20, 20);
    assert.ok(editor.interaction.preview.pen);
    await editor.pick(to);
    assert.equal(editor.interaction.preview.pen, null, to);
  }
});

test("元に戻せる表示のときだけ元に戻り、ペンで描いている間はどちらもできない", async () => {
  const editor = await canvas();
  await editor.pick("path");
  await editor.press(20, 20);
  assert.equal(editor.interaction.canUndo, false);
  await editor.act(() => editor.interaction.stepHistory("undo"));
  assert.equal(editor.session.state.design.children.length, 1);

  await editor.pick("select");
  assert.deepEqual([editor.interaction.canUndo, editor.interaction.canRedo], [true, false]);
  await editor.act(() => editor.interaction.stepHistory("undo"));
  assert.equal(editor.session.state.design.children.length, 0);
  assert.deepEqual([editor.interaction.canUndo, editor.interaction.canRedo], [false, true]);
  await editor.act(() => editor.interaction.stepHistory("redo"));
  assert.equal(editor.session.state.design.children.length, 1);
});
