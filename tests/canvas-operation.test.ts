import assert from "node:assert/strict";
import { test } from "vitest";
import { type PointerEvent, useState } from "react";

import { IDENTITY_TRANSFORM } from "../src/document/transform.ts";
import type { PathNode } from "../src/document/types.ts";
import { renderHook } from "./support/renderHook.tsx";
import { resolveForScreen } from "../src/rendering/resolveForScreen.ts";
import { useCanvasInteraction } from "../src/pages/editor/hooks/useCanvasInteraction.ts";
import { useEditorDocument } from "../src/pages/editor/hooks/useEditorDocument.ts";
import { canStartOperation, locksCamera } from "../src/pages/editor/canvasOperation.ts";
import type { CanvasOperation, DrawTool, PenState } from "../src/pages/editor/types.ts";
import { document as designDocument, path, rectangle, success } from "./support/factories.ts";
import { dragGroup, dragNode, grabNode } from "../src/pages/editor/dragging.ts";

const point = { x: 0, y: 0 };
const pen: PenState = { points: [point], cursor: point, parentId: null, parentTransform: IDENTITY_TRANSFORM };
const pan = { pointerId: 1, clientX: 0, clientY: 0, scrollLeft: 0, scrollTop: 0 };
const box = designDocument(rectangle({ id: "a", width: 40, height: 40 }), rectangle({ id: "b", y: 100, width: 40, height: 40 }), rectangle({ id: "wall", x: 200, width: 40, height: 40 }));
const pressed = { original: box, resolved: box, pointerId: 1, clientX: 0, clientY: 0, zoom: 1 };
const group = { mode: "group" as const, ids: ["a", "b"], ...pressed };
const active: Record<CanvasOperation["kind"], CanvasOperation> = {
  drag: { kind: "drag", drag: group, guides: [], slot: null },
  pathPoint: { kind: "pathPoint", drag: { original: box, world: IDENTITY_TRANSFORM, node: path(), index: 0, part: "anchor", pointerId: 1 } },
  draw: { kind: "draw", drawing: { pointerId: 1, tool: "rectangle", start: point, end: point, parentId: null, parentTransform: IDENTITY_TRANSFORM } },
  pen: { kind: "pen", pen },
  marquee: { kind: "marquee", region: { pointerId: 1, start: point, end: point, additive: false } },
  pan: { kind: "pan", pan, pen: null },
};
const kinds = Object.keys(active) as CanvasOperation["kind"][];
const toolFor: Record<CanvasOperation["kind"], DrawTool> = { drag: "select", pathPoint: "select", marquee: "select", draw: "rectangle", pen: "path", pan: "select" };

test("何もしていなければ、選んだツールの操作だけを左ボタンで始められる", () => {
  for (const kind of kinds.filter((item) => item !== "pan")) {
    const idle = { active: null, tool: toolFor[kind], button: 0, spacePressed: false };
    assert.equal(canStartOperation(kind, idle), true, kind);
    assert.equal(canStartOperation(kind, { ...idle, button: 1 }), false, `${kind} を中ボタンで`);
    assert.equal(canStartOperation(kind, { ...idle, spacePressed: true }), false, `${kind} を Space を押しながら`);
    assert.equal(canStartOperation(kind, { ...idle, tool: kind === "pen" ? "select" : "path" }), false, `${kind} を別のツールで`);
  }
});

test("操作の途中では別の操作を始めず、ペンの途中の表示の移動だけを始められる", () => {
  for (const current of kinds) for (const next of kinds) {
    const allowed = canStartOperation(next, { active: active[current], tool: toolFor[next], button: next === "pan" ? 1 : 0, spacePressed: false });
    assert.equal(allowed, current === "pen" && next === "pan", `${current} の途中で ${next}`);
  }
});

test("表示の移動は、中ボタンか Space で、どのツールでも始められる", () => {
  for (const tool of ["select", "rectangle", "path"] as const) {
    assert.equal(canStartOperation("pan", { active: null, tool, button: 1, spacePressed: false }), true);
    assert.equal(canStartOperation("pan", { active: null, tool, button: 0, spacePressed: true }), true);
    assert.equal(canStartOperation("pan", { active: null, tool, button: 0, spacePressed: false }), false);
  }
});

test("ホイールでの移動と拡大は、要素や点を動かす間と表示の移動の間だけ止める", () => {
  assert.deepEqual(kinds.filter((kind) => locksCamera(active[kind])), ["drag", "pathPoint", "pan"]);
});

test("複数の要素は、まとめた範囲でスナップし、同じ量だけ動く", () => {
  const { document, guides } = dragGroup(group, { x: 157, y: 0 });
  assert.deepEqual(success(document).children.map((node) => [node.x, node.y]), [[160, 0], [160, 100], [200, 0]]);
  assert.ok(guides.some((guide) => guide.orientation === "vertical" && guide.position === 200));
  assert.equal(dragGroup(group, { x: 0, y: 0 }).document.type, "Success");
});

test("1 つの要素の移動とリサイズは、近い要素の端にスナップする", () => {
  const grabbed = grabNode({ resolved: box }, "a")!;
  const moved = dragNode({ ...pressed, ...grabbed, mode: "move" }, { x: 157, y: 7 });
  assert.equal(success(moved.document).children[0].x, 160);
  const resized = dragNode({ ...pressed, ...grabbed, mode: "resize", corner: { x: 1, y: 1 } }, { x: 157, y: 7 });
  assert.deepEqual([success(resized.document).children[0].width, resized.guides[0].position], [200, 200]);
});

/** 矩形とパスのある文書のキャンバス。 */
async function canvas() {
  const page = Object.assign(new EventTarget(), { createElement: () => ({ getContext: () => null }), activeElement: null });
  Object.assign(globalThis, { Element: class {}, document: page });
  const line = path({ id: "line", x: 200, y: 0, width: 100, height: 100 });
  const hook = await renderHook(() => {
    const session = useEditorDocument();
    const drawToolState = useState<DrawTool>("select");
    const resolved = resolveForScreen(session.state.design);
    return { session, interaction: useCanvasInteraction(session, drawToolState, { resolved, shown: resolved }) };
  });
  hook.current.interaction.viewport.viewportRef.current = { getBoundingClientRect: () => ({ left: 0, top: 0 }) } as HTMLElement;
  const box = rectangle({ id: "box", width: 40, height: 40 });
  await hook.act(() => { hook.current.session.editor.recordDocument(designDocument(box, line)); });
  const surface = { setPointerCapture() {} };
  const event = <T extends Element>(x: number, y: number, values: object = {}) => ({ button: 0, pointerId: 1, clientX: x, clientY: y, target: surface, currentTarget: surface,
    preventDefault() {}, stopPropagation() {}, ...values }) as unknown as PointerEvent<T>;
  const handlers = () => hook.current.interaction.handlers;
  return {
    get interaction() { return hook.current.interaction; },
    get session() { return hook.current.session; },
    node: (id: string) => hook.current.session.state.design.children.find((node) => node.id === id)!,
    box, line, act: hook.act, event, handlers,
    grabPoint: () => hook.act(() => handlers().onPathPointPointerDown(event(200, 0), hook.current.session.state.design.children[1] as PathNode, 0, "anchor")),
    /** 要素を押して (30, 0) 動かして離す。 */
    dragBox: (pointerId: number) => hook.act(() => {
      handlers().onNodePointerDown(event(10, 10, { pointerId }), box);
      handlers().onNodePointerMove(event(40, 10, { pointerId }));
      handlers().onNodePointerUp(pointerId);
    }),
    lostCapture: () => hook.act(() => { page.dispatchEvent(Object.assign(new Event("lostpointercapture"), { pointerId: 1 })); }),
  };
}

test("パスの点を動かしている途中に別の指で要素を押しても、要素は動かず、点のドラッグが続く", async () => {
  const editor = await canvas();
  await editor.grabPoint();
  await editor.dragBox(2);
  assert.equal(editor.node("box").x, 0);
  assert.equal(editor.interaction.isDragging(), true);
  await editor.act(() => editor.handlers().onPathPointPointerUp(1));
  assert.equal(editor.interaction.isDragging(), false);
  await editor.dragBox(2);
  assert.equal(editor.node("box").x, 30);
});

test("範囲選択の途中に別の指で要素を押しても、要素は動かず、選択も変わらない", async () => {
  const editor = await canvas();
  await editor.act(() => editor.handlers().onWorldPointerDown(editor.event(100, 100)));
  await editor.dragBox(2);
  assert.equal(editor.node("box").x, 0);
  assert.ok(editor.interaction.preview.selection);
  assert.deepEqual(editor.session.state.selectedIds, []);
});

test("動かしているパスの点が画面から消えたら、動かす前に戻し、次の操作を始められる", async () => {
  const editor = await canvas();
  const before = editor.session.state.design;
  await editor.grabPoint();
  await editor.act(() => editor.handlers().onPathPointPointerMove(editor.event(230, 40)));
  assert.notEqual(editor.session.state.design, before);
  await editor.lostCapture();
  assert.equal(editor.session.state.design, before);
  await editor.dragBox(1);
  assert.equal(editor.node("box").x, 30);
});

test("ペンの途中で表示を動かしても描きかけは残り、続きの点を打てる", async () => {
  const editor = await canvas();
  await editor.act(() => editor.interaction.setDrawTool("path"));
  await editor.act(() => editor.handlers().onWorldPointerDown(editor.event(400, 400)));
  const before = editor.interaction.viewport.camera.scrollLeft;
  await editor.act(() => editor.handlers().onPanPointerDown(editor.event(0, 0, { button: 1 })));
  await editor.act(() => editor.handlers().onPanPointerMove(editor.event(50, 0)));
  assert.equal(editor.interaction.viewport.camera.scrollLeft, before - 50);
  assert.equal(editor.interaction.preview.pen?.points.length, 1);
  await editor.act(() => editor.handlers().onPanPointerUp(1));
  await editor.act(() => editor.handlers().onWorldPointerDown(editor.event(500, 400)));
  assert.equal(editor.interaction.preview.pen?.points.length, 2);
});

test("表示を動かしている途中にペンからほかのツールへ替えると、描きかけだけを取り消す", async () => {
  const editor = await canvas();
  await editor.act(() => editor.interaction.setDrawTool("path"));
  await editor.act(() => editor.handlers().onWorldPointerDown(editor.event(400, 400)));
  await editor.act(() => editor.handlers().onPanPointerDown(editor.event(0, 0, { button: 1 })));
  await editor.act(() => editor.interaction.setDrawTool("select"));
  assert.equal(editor.interaction.preview.pen, null);
  const before = editor.interaction.viewport.camera.scrollLeft;
  await editor.act(() => editor.handlers().onPanPointerMove(editor.event(50, 0)));
  assert.equal(editor.interaction.viewport.camera.scrollLeft, before - 50);
});
