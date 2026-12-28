import { expect, test, vi } from "vitest";

import { renderHook } from "./support/renderHook.tsx";
import { useEditorShortcuts } from "@/pages/editor/hooks/useEditorShortcuts.ts";

test("Ctrl+R は入力中も再読み込みを止め、R 単独は入力できる", async () => {
  const target = Object.assign(new EventTarget(), { tagName: "INPUT", HTMLIFrameElement: class {} });
  vi.stubGlobal("window", target);
  try {
    await renderHook(() => useEditorShortcuts({}));
    const press = (ctrlKey: boolean) => target.dispatchEvent(Object.assign(
      new Event("keydown", { cancelable: true }), { key: "r", ctrlKey },
    ));
    expect(press(true)).toBe(false);
    expect(press(false)).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});
