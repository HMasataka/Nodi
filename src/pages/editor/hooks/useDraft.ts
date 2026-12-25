import { type ChangeEvent, useState } from "react";

type DraftProps = {
  value: string;
  onChange(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void;
  onBlur(): void;
};

// 入力欄の下書き。入力中は下書きを持ち、欄を離れたときに値が変わっていれば確定する。
// 元に戻すや MCP などで外から値が変わったときは、下書きを新しい値に置き換える。値を key に入れて作り直すと、確定した後のフォーカスが消える。
export function useDraft(value: string, onCommit: (draft: string) => void): DraftProps {
  const [draft, setDraft] = useState(value);
  const [source, setSource] = useState(value);
  if (source !== value) {
    setSource(value);
    setDraft(value);
  }
  return {
    value: draft,
    onChange: (event) => setDraft(event.currentTarget.value),
    onBlur: () => {
      if (draft !== value) onCommit(draft);
      // 確定しなかった（親が値を変えなかった）ときは元の値に戻す。変えたときは次の描画で新しい値に置き換わる。
      setDraft(value);
    },
  };
}
