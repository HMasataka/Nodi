import { expect, test, vi } from "vitest";

import { useEditorShortcuts } from "@/pages/editor/hooks/useEditorShortcuts.ts";

vi.mock("react", () => ({
  useEffect: (setup: () => void) => setup(),
  useRef: (current: unknown) => ({ current }),
}));

test("Ctrl+R は入力中も再読み込みを止め、R 単独は入力できる", () => {
  const target = Object.assign(new EventTarget(), { tagName: "INPUT" });
  vi.stubGlobal("window", target);
  try {
    useEditorShortcuts({});
    const press = (ctrlKey: boolean) => target.dispatchEvent(Object.assign(
      new Event("keydown", { cancelable: true }), { key: "r", ctrlKey },
    ));
    expect(press(true)).toBe(false);
    expect(press(false)).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});
