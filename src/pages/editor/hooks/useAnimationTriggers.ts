import { activeAnimationTriggers } from "@/document/animation.ts";
import type { DocumentNode } from "@/document/types.ts";
import { useState } from "react";

/** ポインタを重ねた・押した要素を覚え、要素ごとに動かすアニメーションのきっかけを求める。`handlers` はキャンバスに渡す。 */
export function useAnimationTriggers() {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [clickedIds, setClickedIds] = useState<ReadonlySet<string>>(new Set());
  const interaction = { hoveredIds: new Set(hoveredId ? [hoveredId] : []), clickedIds };
  return {
    triggersOf: (node: DocumentNode) => activeAnimationTriggers(node, interaction),
    handlers: {
      onNodeEnter: (id: string) => setHoveredId(id),
      onNodeLeave: (id: string) => setHoveredId((current) => current === id ? null : current),
      onNodeClick: (id: string) => setClickedIds((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
      }),
    },
  };
}
