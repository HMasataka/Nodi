import assert from "node:assert/strict";
import { test } from "vitest";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { Animation } from "../src/document/types.ts";
import { noOperation } from "./support/handlers.ts";
import { rectangle } from "./support/factories.ts";
import { Timeline } from "../src/pages/editor/components/organisms/Timeline/Timeline.tsx";

test("タイムラインが再生・シークとキーフレーム編集欄を表示する", async () => {
  const animation: Animation = {
    id: "a1", name: "フェード", trigger: "load", duration: 1000, delay: 0, repeat: 1,
    tracks: [{ property: "opacity", keyframes: [
      { time: 0, value: 1, easing: "linear" }, { time: 1000, value: 0, easing: "ease-out" },
    ] }],
  };
  const node = rectangle({ animations: [animation] });
  const markup = renderToStaticMarkup(createElement(Timeline, {
    node, playback: { playhead: 500, playing: false, play: noOperation, pause: noOperation, stop: noOperation, seek: noOperation },
    scrollProgress: 0, onScrollProgress: noOperation, activeAnimationId: null, onSelectAnimation: noOperation, onClose: noOperation,
    onAddAnimation: noOperation, onRemoveAnimation: noOperation, onSetTiming: noOperation,
    onAddKeyframe: noOperation, onSetKeyframe: noOperation, onRemoveKeyframe: noOperation,
  }));
  assert.match(markup, /500 \/ 1000 ms/);
  assert.match(markup, /aria-label="再生"/);
  assert.match(markup, /aria-checked="true"[^>]*>フェード</);
  assert.match(markup, /class="timeline-track-label">不透明度</);
  assert.equal(markup.match(/class="timeline-keyframe[" ]/g)?.length, 2);
  assert.match(markup, /value="load" selected=""/);
  assert.match(markup, /aria-label="アニメーションを追加"/);
});
