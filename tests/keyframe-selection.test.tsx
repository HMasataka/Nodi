import assert from "node:assert/strict";
import { test } from "vitest";

import type { Animation, DocumentNode } from "../src/document/types.ts";
import { fakeEvent, mount } from "./support/mount.ts";

import { noOperation } from "./support/handlers.ts";
import { rectangle } from "./support/factories.ts";
import { Timeline } from "../src/pages/editor/components/organisms/Timeline/Timeline.tsx";

const animation = (id: string): Animation => ({ id, name: id, trigger: "load", duration: 1000, delay: 0, repeat: 1,
  tracks: [{ property: "opacity", keyframes: [{ time: 0, value: 0, easing: "linear" }, { time: 500, value: 1, easing: "linear" }] }] });
const KEYFRAME = "不透明度 0 ms のキーフレーム";

async function timeline() {
  const shown: { node: DocumentNode; animationId: string } = { node: rectangle({ id: "a", animations: [animation("fade"), animation("pop")] }), animationId: "fade" };
  const removed: unknown[] = [];
  const page = await mount(() => <Timeline node={shown.node} playback={{ playhead: 0, playing: false, play: noOperation, pause: noOperation, stop: noOperation, seek: noOperation }}
    scrollProgress={0} onScrollProgress={noOperation} activeAnimationId={shown.animationId} onSelectAnimation={noOperation} onClose={noOperation} onAddAnimation={() => null} onRemoveAnimation={noOperation}
    onSetTiming={noOperation} onAddKeyframe={noOperation} onSetKeyframe={noOperation} onRemoveKeyframe={(...values) => removed.push(values)} />);
  // キーボードの Enter と Space は、ブラウザがボタンの click に変える。
  const press = (label: string) => page.act(() => page.get(label).props.onClick(fakeEvent(page.get(label))));
  return { page, shown, removed, press };
}

test("キーフレームをキーボードで選んで削除できる", async () => {
  const { page, removed, press } = await timeline();
  assert.equal(page.get("キーフレームを削除").props.disabled, true);
  await press(KEYFRAME);
  assert.equal(page.get(KEYFRAME).props["aria-pressed"], true);
  await press("キーフレームを削除");
  assert.deepEqual(removed, [["fade", "opacity", 0]]);
});

test("アニメーションや要素を替えると、同じ属性と時刻のキーフレームがあっても選択が外れ、戻しても選ばれない", async () => {
  const { page, shown, press } = await timeline();
  const switches = [
    [() => { shown.animationId = "pop"; }, () => { shown.animationId = "fade"; }],
    [() => { shown.node = rectangle({ id: "b", animations: [animation("fade")] }); }, () => { shown.node = rectangle({ id: "a", animations: [animation("fade"), animation("pop")] }); }],
  ];
  for (const [leave, back] of switches) {
    await press(KEYFRAME);
    for (const change of [leave, back]) {
      change();
      await page.update();
      assert.equal(page.get(KEYFRAME).props["aria-pressed"], false);
      assert.equal(page.get("キーフレームを削除").props.disabled, true);
    }
  }
});
