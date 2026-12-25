import { type Ref, useRef, useState } from "react";

import { isComposingKey } from "@/pages/editor/composingKey.ts";

type RenameInputProps = {
  value: string;
  label: string;
  className?: string;
  ref?: Ref<HTMLInputElement>;
  /** 編集を終えたとき。変わった名前（前後の空白は除く）を渡し、取り消し・空・元と同じ名前なら null を渡す。 */
  onDone(name: string | null): void;
};

// 名前をその場で変える入力。Enter か欄の外を押して確定し、Esc で取り消す。どちらでも onDone を1回だけ呼ぶので、受け取った側で欄を閉じる。
export function RenameInput({ value, label, className, ref, onDone }: RenameInputProps) {
  const [draft, setDraft] = useState(value);
  const done = useRef(false);
  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    const name = draft.trim();
    onDone(commit && name !== "" && name !== value ? name : null);
  };
  return <input ref={ref} className={className ? `rename-input ${className}` : "rename-input"} value={draft} aria-label={label} spellCheck={false} autoFocus
    onFocus={(event) => event.currentTarget.select()}
    onChange={(event) => setDraft(event.currentTarget.value)}
    onBlur={() => finish(true)}
    onKeyDown={(event) => {
      if (isComposingKey(event.nativeEvent)) return;
      if (event.key === "Enter") finish(true);
      if (event.key === "Escape") { event.preventDefault(); finish(false); }
    }} />;
}
