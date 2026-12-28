import type { Ref } from "react";

import { useDraft } from "@/pages/editor/hooks/useDraft.ts";

interface AnnotationEditorProps {
  /** 今の注記。注記がなければ null。 */
  annotation: string | null;
  /** 入力欄から離れたときに、変わった本文を渡す。空にしたときは null を渡す。 */
  onCommit(annotation: string | null): void;
  autoFocus?: boolean;
  ref?: Ref<HTMLTextAreaElement>;
}

// 注記の本文。複数行で書け、入力欄から離れたときに確定する。空白だけにすると注記を外す。
export function AnnotationEditor({ annotation, onCommit, autoFocus, ref }: AnnotationEditorProps) {
  const draft = useDraft(annotation ?? "", (text) => {
    const next = text.trim() === "" ? null : text;
    if (next !== annotation) onCommit(next);
  });
  return <textarea ref={ref} id="node-annotation" className="content-editor" {...draft} aria-label="注記" placeholder="デザインの意図や実装の注意" autoFocus={autoFocus} />;
}
