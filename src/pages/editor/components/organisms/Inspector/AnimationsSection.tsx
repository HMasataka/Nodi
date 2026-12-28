import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { TRIGGERS } from "@/pages/editor/components/molecules/TimelineHeader";
import type { Animation, DocumentNode } from "@/document/types";

// アニメーションの一覧。名前とトリガーの行を並べ、押すとタイムラインでそのアニメーションを開く。設定はタイムラインで行う。
function AnimationList({ animations, onOpen }: { animations: readonly Animation[]; onOpen?(id: string): void }) {
  if (animations.length === 0) return null;
  return <div className="animation-rows">
    {animations.map((animation) => <button key={animation.id} type="button" className="animation-row" disabled={!onOpen} onClick={() => onOpen?.(animation.id)}>
      <span className="animation-row-name">{animation.name}</span>
      <span className="animation-row-trigger">{TRIGGERS.find((trigger) => trigger.value === animation.trigger)?.label}</span>
    </button>)}
  </div>;
}

// アニメーションの設定はタイムラインで行う。タイムラインは選んだ要素（インスタンス）を編集するので、上書きの状態では並びを見るだけにする。
export function AnimationsSection({ node, editing, onOpenAnimation, onAddAnimation }: Pick<InspectorProps, "onOpenAnimation" | "onAddAnimation"> & { node: DocumentNode; editing: boolean }) {
  return <Section id="animations" title={OVERRIDE_LABELS.animations} resetPaths={["animations"]}
    action={editing ? undefined : { kind: "add", label: "アニメーションを追加", onClick: onAddAnimation }}>
    <AnimationList animations={node.animations} onOpen={editing ? undefined : onOpenAnimation} />
  </Section>;
}
