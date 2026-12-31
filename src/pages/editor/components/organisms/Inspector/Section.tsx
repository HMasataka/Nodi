import { type ReactNode, useContext } from "react";

import { OverrideScopeContext } from "@/pages/editor/components/atoms/Overridable";
import { SectionHeader, type SectionHeaderAction } from "@/pages/editor/components/molecules/SectionHeader";

// プロパティの節。見出しと中身を一組にし、節の間は CSS で区切り線を引く。
// `resetPaths` は並びを丸ごと上書きする節（影・アニメーションなど）の属性で、上書きの状態で上書きしていれば見出しの右端に戻すを置く。
export function Section({ id, title, action, resetPaths, children }: { id: string; title: string; action?: SectionHeaderAction | readonly SectionHeaderAction[]; resetPaths?: readonly string[]; children: ReactNode }) {
  const scope = useContext(OverrideScopeContext);
  const overridden = scope && resetPaths ? scope.overriddenAmong(resetPaths) : [];
  const reset = scope && overridden.length > 0 ? { label: `${title}の上書きを戻す`, onClick: () => scope.reset(overridden) } : undefined;
  return <section className="inspector-section" aria-labelledby={`inspector-${id}`}>
    <SectionHeader id={`inspector-${id}`} title={title} action={action} reset={reset} />
    {children}
  </section>;
}
