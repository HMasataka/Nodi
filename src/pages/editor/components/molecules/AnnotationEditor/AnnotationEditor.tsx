import { useState } from "react";

interface AnnotationEditorProps {
  /** 今の注記。注記がなければ null。 */
  annotation: string | null;
  /** 入力欄から離れたときに、変わった本文を渡す。空にしたときは null を渡す。 */
  onCommit(annotation: string | null): void;
  autoFocus?: boolean;
}

export const ANNOTATION_EDITOR_ID = "node-annotation";

// 注記の本文。複数行で書け、入力欄から離れたときに確定する。空白だけにすると注記を外す。
export function AnnotationEditor({ annotation, onCommit, autoFocus }: AnnotationEditorProps) {
  const [draft, setDraft] = useState(annotation ?? "");
  return <textarea id={ANNOTATION_EDITOR_ID} className="content-editor" value={draft} aria-label="注記" placeholder="デザインの意図や実装の注意"
    autoFocus={autoFocus}
    onChange={(event) => setDraft(event.currentTarget.value)}
    onBlur={() => {
      const next = draft.trim() === "" ? null : draft;
      if (next !== annotation) onCommit(next);
    }} />;
}
