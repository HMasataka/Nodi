import { createContext, useContext } from "react";

import type { DocumentNode } from "@/document/types";

/** 選べる要素の ID。渡さなければ、どの要素も選べるものとして扱う。 */
export const SelectableContext = createContext<ReadonlySet<string> | null>(null);
/** 外側で一番近い、選べる要素。 */
export const PressTargetContext = createContext<DocumentNode | null>(null);

/** 要素を押したときに選ぶ要素。文書にないインスタンスの中の要素を押したときは、そのインスタンスにする。 */
export function usePressTarget(node: DocumentNode): DocumentNode {
  const selectable = useContext(SelectableContext);
  const outer = useContext(PressTargetContext);
  return !outer || !selectable || selectable.has(node.id) ? node : outer;
}
