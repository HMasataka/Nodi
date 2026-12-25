import { type InputHTMLAttributes, type KeyboardEvent, useId } from "react";

import { isComposingKey } from "@/pages/editor/composingKey.ts";
import { useDraft } from "@/pages/editor/hooks/useDraft.ts";

// Enter で確定する入力に共通の振る舞い。blur させて onBlur 側の確定処理に流す。
export function blurOnEnter(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key === "Enter" && !isComposingKey(event.nativeEvent)) event.currentTarget.blur();
}

type FieldProps = {
  label: string;
  value: string;
  onCommit(value: string): void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange" | "onBlur" | "onKeyDown" | "id">;

// 28px 高で左にラベルを持つ入力欄。入力中は下書きを持ち、blur か Enter で値が変わっていれば確定する。
export function Field({ label, value, onCommit, className, ...props }: FieldProps) {
  const id = useId();
  const draft = useDraft(value, onCommit);
  return <div className={className ? `field ${className}` : "field"}>
    <label className="field-label-text" htmlFor={id}>{label}</label>
    <input {...props} {...draft} id={id} spellCheck={props.spellCheck ?? false} onKeyDown={blurOnEnter} />
  </div>;
}
