import assert from "node:assert/strict";
import { test } from "vitest";

import type { Animation } from "../src/document/types.ts";
import { noOperation } from "./support/handlers.ts";
import { RenameInput } from "../src/pages/editor/components/atoms/RenameInput/RenameInput.tsx";
import { TimelineHeader } from "../src/pages/editor/components/molecules/TimelineHeader/TimelineHeader.tsx";
import { fakeEvent, mount } from "./support/mount.ts";

type Finish = "Enter" | "Escape" | "blur";

/** `typed` を入力して `finish` で終えたときに、onDone が受け取った値の一覧。 */
async function rename(typed: string, finish: Finish): Promise<(string | null)[]> {
  const done: (string | null)[] = [];
  const page = await mount(() => <RenameInput value="Fade" label="名前" onDone={(name) => done.push(name)} />);
  const input = page.get("名前");
  input.focus();
  await page.act(() => input.props.onChange(fakeEvent(input, { currentTarget: { value: typed } })));
  await page.act(() => finish === "blur" ? input.blur() : input.props.onKeyDown(fakeEvent(input, { key: finish })));
  await page.act(() => input.blur());
  return done;
}

test("名前の変更は、Enter か欄の外で確定、Esc で取り消し、どの場合も1回だけ終わりを知らせる", async () => {
  assert.deepEqual(await rename("Slide", "Enter"), ["Slide"]);
  assert.deepEqual(await rename("Slide", "blur"), ["Slide"]);
  assert.deepEqual(await rename("Slide", "Escape"), [null]);
});

test("前後の空白は除き、空や元と同じ名前では変えずに終わる", async () => {
  assert.deepEqual(await rename("  Slide ", "Enter"), ["Slide"]);
  assert.deepEqual(await rename(" Fade ", "blur"), [null]);
  assert.deepEqual(await rename("Fade", "blur"), [null]);
  assert.deepEqual(await rename("  ", "Enter"), [null]);
});

test("変換を確定する Enter と変換を取り消す Esc では、名前の変更を終えない", async () => {
  const done: (string | null)[] = [];
  const page = await mount(() => <RenameInput value="Fade" label="名前" onDone={(name) => done.push(name)} />);
  const input = page.get("名前");
  await page.act(() => input.props.onChange(fakeEvent(input, { currentTarget: { value: "日本" } })));
  for (const key of ["Enter", "Escape"]) await page.act(() => input.props.onKeyDown(fakeEvent(input, { key, nativeEvent: { isComposing: true, keyCode: 229 } })));
  assert.deepEqual(done, []);
  await page.act(() => input.props.onKeyDown(fakeEvent(input, { key: "Enter" })));
  assert.deepEqual(done, ["日本"]);
});

const animation: Animation = { id: "a", name: "Fade", trigger: "load", duration: 800, delay: 0, repeat: 1, tracks: [] };

async function header() {
  const names: unknown[] = [];
  const page = await mount(() => <TimelineHeader animations={[animation]} active={animation} canAdd playhead={0} playing={false} onSelect={noOperation} onAdd={noOperation} onRemove={noOperation}
    onSetTiming={(_, patch) => names.push(patch.name)} onPlay={noOperation} onPause={noOperation} onClose={noOperation} />);
  // 押した時点で欄からフォーカスが移るかは、mousedown の既定の動作を止めたかで決まる。
  const pressPen = async () => {
    const pen = page.get("名前を変更");
    const down = fakeEvent(pen);
    await page.act(() => pen.props.onMouseDown(down));
    if (!down.defaultPrevented && page.has("アニメーションの名前")) await page.act(() => page.get("アニメーションの名前").blur());
    await page.act(() => page.get("名前を変更").props.onClick(fakeEvent(pen)));
  };
  await pressPen();
  assert.ok(page.has("アニメーションの名前"));
  page.get("アニメーションの名前").focus();
  return { page, names, pressPen };
}

test("アニメーションの名前の欄は、変えずに外を押しても閉じる", async () => {
  const { page, names } = await header();
  await page.act(() => page.get("アニメーションの名前").blur());
  assert.equal(page.has("アニメーションの名前"), false);
  assert.deepEqual(names, []);
});

test("名前を変えてからペンのボタンを押すと、確定して閉じたままになる", async () => {
  const { page, names, pressPen } = await header();
  const input = page.get("アニメーションの名前");
  await page.act(() => input.props.onChange(fakeEvent(input, { currentTarget: { value: "Slide" } })));
  await pressPen();
  assert.equal(page.has("アニメーションの名前"), false);
  assert.deepEqual(names, ["Slide"]);
});
