import { useEffect, useRef } from "react";

import { isComposingKey } from "@/pages/editor/composingKey.ts";
import { isTextEditingTarget, matchShortcut, runsWhileEditing, type Shortcut, type ShortcutId } from "@/pages/editor/shortcuts.ts";

// 実行できたときは true を返す。false や undefined のときは既定の動作（スクロールなど）を止めない。
export type ShortcutHandlers = { [K in ShortcutId]?: (shortcut: Extract<Shortcut, { id: K }>) => boolean | void };

// 割り当てたショートカットを window の keydown で受けて実行する。入力中は文字入力を奪わない。
// `disabled` の間（ダイアログの表示中など）は実行せず、ブラウザの既定の動作（ページの保存など）だけを止める。
export function useEditorShortcuts(handlers: ShortcutHandlers, disabled = false) {
  const latest = useRef({ handlers, disabled });
  latest.current = { handlers, disabled };
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isComposingKey(event)) return;
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === "r") {
        event.preventDefault();
        return;
      }
      const shortcut = matchShortcut(event);
      const handler = shortcut ? latest.current.handlers[shortcut.id] as ((value: Shortcut) => boolean | void) | undefined : undefined;
      if (!shortcut || !handler) return;
      if (latest.current.disabled) { event.preventDefault(); return; }
      if (isTextEditingTarget(event.target)) {
        if (!runsWhileEditing(shortcut.id)) return;
        // 入力欄は blur で確定するため、下書きを確定してから保存・開くを実行する。
        if (event.target instanceof HTMLElement) event.target.blur();
      }
      if (handler(shortcut) !== false) event.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
