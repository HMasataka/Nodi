import assert from "node:assert/strict";
import { test } from "vitest";

import { besideInspector } from "../src/pages/editor/hooks/usePopover.ts";

const element = (rect: { top: number; left: number }, panel: { left: number } | null) =>
  ({ getBoundingClientRect: () => rect, closest: () => panel && { getBoundingClientRect: () => panel } }) as unknown as HTMLElement;

test("選択肢は欄の上端にそろえ、面の幅の分だけパネルの左へ 8px 離して置く", () => {
  assert.deepEqual(besideInspector(element({ top: 120, left: 1176 }, { left: 1160 })), { top: 120, left: "max(8px, calc(1160px - var(--popover-width) - 8px))" });
  assert.deepEqual(besideInspector(element({ top: 40, left: 500 }, null)), { top: 40, left: "max(8px, calc(500px - var(--popover-width) - 8px))" });
});
