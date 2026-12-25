import { type CSSProperties, type RefObject, useEffect, useRef, useState } from "react";

import { isComposingKey } from "@/pages/editor/composingKey.ts";

/** 画面上の置き場所。スクロールする領域の外に出せるよう、position: fixed で置く。 */
export type PopoverPlacement = Pick<CSSProperties, "top" | "left" | "right">;

type PopoverOptions = {
  /** 開いたボタンから置き場所を求める。省くと CSS の位置のまま開く。 */
  place?(opener: HTMLElement): PopoverPlacement;
  defaultOpen?: boolean;
};

export type Popover = {
  open: boolean;
  /** 開くボタンを押したとき。開いていれば閉じる。 */
  toggle(): void;
  /** 閉じる。`restoreFocus` が true なら、フォーカスを開くボタンに戻す。 */
  close(restoreFocus: boolean): void;
  /** 開くボタン（aria-haspopup を持つ）と、開いた面を包む要素に付ける。 */
  anchorProps: { ref: RefObject<HTMLDivElement | null> };
  /** 開いた面に付ける。 */
  style: CSSProperties | undefined;
};

/** プロパティの左隣に、欄の上端をそろえて置く。面の幅は CSS の --popover-width から取る。 */
export function besideInspector(opener: HTMLElement): PopoverPlacement {
  const field = opener.getBoundingClientRect();
  const panel = opener.closest("aside")?.getBoundingClientRect() ?? field;
  return { top: field.top, left: `max(8px, calc(${panel.left}px - var(--popover-width) - 8px))` };
}

// ボタンから開くメニューや選択肢の、開閉と置き場所。外側を押すか Esc で閉じる。
export function usePopover({ place, defaultOpen = false }: PopoverOptions = {}): Popover {
  const [state, setState] = useState<{ placement?: PopoverPlacement } | null>(defaultOpen ? {} : null);
  const anchor = useRef<HTMLDivElement>(null);
  const open = state !== null;
  const opener = () => anchor.current?.querySelector<HTMLElement>("[aria-haspopup]") ?? null;

  useEffect(() => {
    if (!open) return;
    // キャンバスの要素のように、押したことを上へ伝えない場所でも閉じるよう、伝わる前に受ける。
    const onPointerDown = (event: PointerEvent) => { if (!anchor.current?.contains(event.target as Node)) setState(null); };
    // Esc はプレビューや選択の解除より先に受け、フォーカスがどこにあってもこの面だけを閉じる。上に開いたダイアログで押したときは、ダイアログに任せる。
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isComposingKey(event)) return;
      if (event.target instanceof Element && event.target.closest("[aria-modal='true']")) return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    };
    document.addEventListener("pointerdown", onPointerDown, { capture: true });
    document.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, { capture: true });
      document.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  }, [open]);

  function close(restoreFocus: boolean) {
    setState(null);
    if (restoreFocus) opener()?.focus();
  }

  function toggle() {
    if (open) { setState(null); return; }
    const button = opener();
    setState(place && button ? { placement: place(button) } : {});
  }

  // CSS が決めた左右の位置を外し、渡された側だけで決める。両方が決まると、面がその間いっぱいに広がる。
  const style: CSSProperties | undefined = state?.placement && { position: "fixed", left: "auto", right: "auto", ...state.placement };
  return { open, toggle, close, anchorProps: { ref: anchor }, style };
}
