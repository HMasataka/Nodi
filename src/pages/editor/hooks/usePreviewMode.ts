import type { DocumentNode, FrameNode } from "@/document/types.ts";
import { useCallback, useState } from "react";

// プレビューしているか。選んでいるフレームを対象にし、別のフレームを選ぶと対象もそのフレームに替わる。
// 選択がフレームから外れたら（元に戻すなどで消えたときも）終える。もう一度フレームを選んでも、開く操作をするまで開かない。
export function usePreviewMode(selected: DocumentNode | undefined): { frame: FrameNode | null; canOpen: boolean; toggle(): boolean; close(): void } {
  const [previewing, setPreviewing] = useState(false);
  const target = selected?.type === "frame" ? selected : null;
  if (previewing && !target) setPreviewing(false);
  const close = useCallback(() => setPreviewing(false), []);
  // 開くか閉じる。フレームを選んでいなければ何もせず false を返す。
  function toggle(): boolean {
    if (!target) return false;
    setPreviewing(!previewing);
    return true;
  }
  return { frame: previewing ? target : null, canOpen: target !== null, toggle, close };
}
