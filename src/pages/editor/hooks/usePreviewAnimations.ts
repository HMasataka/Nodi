import { useEffect, useMemo, useState } from "react";

import type { FrameNode } from "@/document/types.ts";
import { usePlayback } from "@/pages/editor/hooks/usePlayback.ts";
import { applyStartedAnimations, lastAnimationEnd, type StartResolver } from "@/document/animation.ts";

type Starts = ReadonlyMap<string, { hover?: number; click?: number }>;

/**
 * プレビューのフレームに、読み込み・ホバー・クリックのアニメーションを当てる。時刻は開いてからの時間で、動くものがない間は止める。
 */
export function usePreviewAnimations(frame: FrameNode) {
  const { playhead, play, pause } = usePlayback();
  const [starts, setStarts] = useState<Starts>(new Map());
  const startOf: StartResolver = (node, trigger) => {
    if (trigger === "load") return 0;
    return trigger === "scroll" ? undefined : starts.get(node.id)?.[trigger];
  };
  const running = playhead < useMemo(() => lastAnimationEnd(frame, startOf), [frame, starts]);
  useEffect(() => { if (running) play(); else pause(); }, [running]);

  const start = (ids: string[], values: { hover?: number; click?: number }) => setStarts((current) => {
    const next = new Map(current);
    for (const id of ids) next.set(id, { ...next.get(id), ...values });
    return next;
  });
  return {
    shown: applyStartedAnimations(frame, playhead, startOf),
    handlers: {
      onNodeEnter: (id: string) => start([id], { hover: playhead }),
      onNodeLeave: (id: string) => start([id], { hover: undefined }),
    },
    /** `ids` は押した要素とその外側の要素。ボタンの中の文字を押したときも、外側のボタンのクリックとして扱う。 */
    press: (ids: string[]) => start(ids, { click: playhead }),
  };
}
