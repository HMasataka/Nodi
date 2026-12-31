import { useMemo, useState } from "react";

import type { VariantAction } from "@/document/types.ts";
import { enclosingInstanceId, type SwitchedVariants } from "@/document/instances.ts";

interface Switches {
  /** 押して切り替えた状態。インスタンスの ID ごとに持つ。 */
  clicked: SwitchedVariants;
  /** 重ねている要素ごとの切り替え。後に重ねたものを優先し、離すと外す。 */
  hovered: readonly { id: string; values: Record<string, string> }[];
}

/** プレビューの操作で切り替えたコンポーネントの状態。文書は変えない。 */
export function usePreviewVariants() {
  const [{ clicked, hovered }, setSwitches] = useState<Switches>({ clicked: new Map(), hovered: [] });
  const switched = useMemo(() => new Map([...clicked, ...hovered.map(({ id, values }) => [enclosingInstanceId(id), values] as const)]), [clicked, hovered]);
  return {
    switched,
    hover: (id: string, { values }: VariantAction) => setSwitches((current) => ({ ...current, hovered: [...current.hovered.filter((item) => item.id !== id), { id, values }] })),
    leave: (id: string) => setSwitches((current) => current.hovered.some((item) => item.id === id) ? { ...current, hovered: current.hovered.filter((item) => item.id !== id) } : current),
    /** 切り替えで隠れた要素からは離れた通知が来ないので、画面から出たときにまとめて外す。 */
    leaveAll: () => setSwitches((current) => current.hovered.length > 0 ? { ...current, hovered: [] } : current),
    // 重ねたまま押したときも切り替わった状態が見えるよう、そのインスタンスのホバーは外す。
    click: (id: string, { values }: VariantAction) => setSwitches((current) => {
      const instanceId = enclosingInstanceId(id);
      return { clicked: new Map(current.clicked).set(instanceId, values), hovered: current.hovered.filter((item) => enclosingInstanceId(item.id) !== instanceId) };
    }),
  };
}
