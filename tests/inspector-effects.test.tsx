import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { noOperation } from "./support/handlers.ts";
import type { Shadow } from "../src/document/types.ts";
import { DEFAULT_BLUR, DEFAULT_GRAIN, DEFAULT_SHADOW, EffectsEditor, nextEffect } from "../src/pages/editor/components/molecules/EffectsEditor/EffectsEditor.tsx";

const shadow: Shadow = { kind: "outer", color: "#00000080", offsetX: 2, offsetY: 4, blur: 8, spread: 1 };
const inner: Shadow = { kind: "inner", color: "#ffffff40", offsetX: 0, offsetY: 1, blur: 2, spread: 0 };

test("見出しの＋は、影・全体ぼかし・ノイズの順にまだ持っていない効果を足し、すべてあれば影をもう1つ足す", () => {
  assert.deepEqual(nextEffect({ shadows: [], blur: 0 }), { shadows: [DEFAULT_SHADOW] });
  assert.deepEqual(nextEffect({ shadows: [shadow], blur: 0 }), { blur: DEFAULT_BLUR });
  assert.deepEqual(nextEffect({ shadows: [], blur: 3 }), { shadows: [DEFAULT_SHADOW] });
  assert.deepEqual(nextEffect({ shadows: [shadow], blur: 3 }), { grain: DEFAULT_GRAIN });
  assert.deepEqual(nextEffect({ shadows: [shadow], blur: 3, grain: DEFAULT_GRAIN }), { shadows: [shadow, DEFAULT_SHADOW] });
});

test("持っている効果だけを、外す操作つきで並べ、影は番号・種類・広がりを出す", () => {
  assert.equal(renderToStaticMarkup(<EffectsEditor shadows={[]} blur={0} onShadows={noOperation} onBlur={noOperation} onGrain={noOperation} />), "");
  const single = renderToStaticMarkup(<EffectsEditor shadows={[shadow]} blur={6} onShadows={noOperation} onBlur={noOperation} onGrain={noOperation} />);
  assert.match(single, /aria-label="影を外す"/);
  assert.match(single, /aria-label="全体ぼかしを外す"/);
  assert.deepEqual([...single.matchAll(/>(X|Y|ぼかし|広がり)<\/label><input[^>]*value="([^"]+)"/g)].map(([, label, value]) => `${label}=${value}`),
    ["X=2", "Y=4", "ぼかし=8", "広がり=1", "ぼかし=6"]);
  const multiple = renderToStaticMarkup(<EffectsEditor shadows={[shadow, inner]} blur={0} onShadows={noOperation} onBlur={noOperation} onGrain={noOperation} />);
  assert.match(multiple, /aria-label="影 1を外す"/);
  assert.match(multiple, /aria-label="影 2を外す"/);
  assert.equal([...multiple.matchAll(/aria-checked="true"[^>]*>(外側|内側)</g)].map(([, label]) => label).join(), "外側,内側");
});
