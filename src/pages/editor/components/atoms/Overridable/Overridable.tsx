import { createContext, type ReactNode, useContext } from "react";

import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { OVERRIDE_LABELS, type OverridePath } from "@/pages/editor/overrideLabels.ts";

/**
 * 上書きの状態のプロパティで、欄が指す属性を上書きしているかを調べ、上書きを外す。
 * `paths` は上書きの差分の属性パス（`.` 区切り。例：`style.fontSize`）。
 */
export interface OverrideScope {
  /** `paths` のうち、上書きしているもの。 */
  overriddenAmong(paths: readonly string[]): string[];
  reset(paths: string[]): void;
}

export const OverrideScopeContext = createContext<OverrideScope | null>(null);

/** 上書きの状態でなければ null。`paths` のうち上書きしているもの。 */
export function useOverrideState(paths: readonly string[]): { overridden: string[]; reset(paths: string[]): void } | null {
  const scope = useContext(OverrideScopeContext);
  return scope ? { overridden: scope.overriddenAmong(paths), reset: scope.reset } : null;
}

// 上書きの状態の欄。上書きしていない属性は定義の値を薄く出し、上書きした属性は濃く出して右に戻すを置く。
// ふだんのプロパティ（上書きの状態でないとき）では、中身をそのまま出す。戻すの名前は、省くと最初の属性の表示名にする。
export function Overridable({ paths, label = OVERRIDE_LABELS[paths[0]], children }: { paths: readonly [OverridePath, ...OverridePath[]]; label?: string; children?: ReactNode }) {
  const state = useOverrideState(paths);
  if (!state) return <>{children}</>;
  const overridden = state.overridden.length > 0;
  return <div className={`override-field${overridden ? " is-overridden" : " is-definition"}`}>
    <div className="override-control">{children}</div>
    {overridden && <IconButton size="small" icon="reset" label={`${label}の上書きを戻す`} onClick={() => state.reset(state.overridden)} />}
  </div>;
}
