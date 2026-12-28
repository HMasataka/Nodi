import { useEffect, useRef } from "react";

const SPACE_PAN_EXCLUDED = "input, textarea, [contenteditable], button:not(.canvas-node):not(.canvas-text):not(.canvas-image)";

/** Space キーを押しているか。入力欄やボタンで押したときは数えない。 */
export function useSpacePressed() {
  const pressed = useRef(false);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.code !== "Space") return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest(SPACE_PAN_EXCLUDED)) return;
      pressed.current = true;
      event.preventDefault();
    }
    function onKeyUp(event: KeyboardEvent) { if (event.code === "Space") pressed.current = false; }
    function onBlur() { pressed.current = false; }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
  return pressed;
}
