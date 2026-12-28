import assert from "node:assert/strict";
import { test } from "vitest";
import { useLayoutEffect } from "react";

import type { DocumentNode } from "../src/document/types.ts";
import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { type FakeElement, mount } from "./support/mount.ts";
import { frame, icon, note, rectangle, sides, text } from "./support/factories.ts";
import { inspectorHandlers, noOperation } from "./support/handlers.ts";

const handlers = { ...inspectorHandlers, onAnnotation: noOperation };

const isField = (element: FakeElement) => ["input", "textarea"].includes(element.tagName);

/** 要素を `before` から `after` に変えたときの、変える前と後の入力欄。 */
async function fieldsAcross(before: DocumentNode, after: DocumentNode) {
  let selected = before;
  const page = await mount(() => <Inspector {...handlers} selected={selected} />);
  const previous = page.all(isField);
  selected = after;
  await page.update();
  return { previous, next: page.all(isField), values: page.all(isField).map((element) => element.props.value) };
}

test("値が変わっても入力欄を作り直さず、フォーカスを保ったまま新しい値を出す", async () => {
  const style = { stroke: { color: "#000000", width: 1, dash: [4, 2] } };
  const cases: [DocumentNode, DocumentNode, unknown[]][] = [
    [rectangle({ annotation: "前", style }), rectangle({ name: "新しい名前", x: 11, y: 12, width: 13, height: 14, rotation: 15, opacity: 0.16, annotation: "後", style: { stroke: { color: "#000000", width: 17, dash: [18, 19] } } }),
      ["新しい名前", "11", "12", "13", "14", "15", "16", "後", "17", "18", "19"]],
    [frame({ layoutMode: "vertical", padding: 10, gap: 1, widthConstraint: { mode: "hug", min: 1 } }), frame({ layoutMode: "vertical", padding: 20, gap: 21, widthConstraint: { mode: "hug", min: 22 } }), ["20", "21", "22"]],
    [text(), text({ content: "本文", style: { fontSize: 31, lineHeight: 32, letterSpacing: 33 } }), ["本文", "31", "32", "33"]],
    [icon(), icon({ style: { strokeWidth: 41 } }), ["41"]],
    [note(), note({ content: "新しいメモ" }), ["新しいメモ"]],
  ];
  for (const [before, after, expected] of cases) {
    const { previous, next, values } = await fieldsAcross(before, after);
    assert.equal(next.length, previous.length, before.type);
    next.forEach((element, index) => assert.ok(element === previous[index], `${before.type} の ${index + 1} 番目の欄が作り直されました`));
    for (const value of expected) assert.ok(values.includes(value), `${before.type} の欄に ${value} が出ていません`);
  }
});

test("別の要素を選んだときは入力欄を作り直し、前の要素の入力の途中を持ち越さない", async () => {
  const { previous, next } = await fieldsAcross(rectangle({ id: "a" }), rectangle({ id: "b" }));
  assert.ok(next.every((element) => !previous.includes(element)));
});

test("元に戻すなどで余白が辺ごとに違う値になったら、4辺の欄を出す", async () => {
  const { values } = await fieldsAcross(frame({ layoutMode: "vertical", padding: 10 }), frame({ layoutMode: "vertical", padding: { ...sides(10), top: 51 } }));
  assert.ok(values.includes("51"));
});

test("外から値が変わったとき、入力欄に前の値を一度も出さない", async () => {
  let selected: DocumentNode = text({ content: "前", style: { color: "#111111" } });
  const values = () => page?.all(isField).map((element) => element.props.value);
  let shown: unknown[][] = [];
  // 画面に反映されるたびに、そのときの欄の値を残す。
  const Recorder = () => { useLayoutEffect(() => { shown.push(values() ?? []); }); return null; };
  let page: Awaited<ReturnType<typeof mount>> | undefined;
  page = await mount(() => <><Inspector {...handlers} selected={selected} /><Recorder /></>);
  shown = [];
  selected = text({ content: "後", style: { color: "#22222280" } });
  await page.update();
  assert.ok(shown.length > 0);
  for (const shownValues of shown) assert.deepEqual(shownValues, values());
  assert.ok(["後", "#222222", "128"].every((value) => values()!.includes(value)));
});
