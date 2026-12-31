import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import type { EditorSelection } from "@/pages/editor/hooks/useEditorDocument";
import { addAnimation, addKeyframe, type AnimationTimingPatch, type KeyframePatch, removeAnimation, removeKeyframe, setAnimationTiming, setKeyframe } from "@/document/commands/index.ts";
import type { AnimatableProperty, Keyframe } from "@/document/types";

/** 選択中の要素のアニメーションとキーフレームの操作。 */
export function timelineActions({ design, applyDocument, applyEdit }: DocumentStore, { selectedId }: EditorSelection) {
  return {
    // 足したアニメーションの ID を返す。タイムラインとプロパティは、足したアニメーションを開くのに使う。
    onAddAnimation: (): string | null => {
      if (!selectedId) return null;
      return applyEdit(addAnimation(design(), selectedId, { name: "アニメーション", trigger: "load" }))?.animation.id ?? null;
    },
    onRemoveAnimation: (animationId: string) => {
      if (selectedId) applyDocument(removeAnimation(design(), selectedId, animationId));
    },
    onSetTiming: (animationId: string, patch: AnimationTimingPatch) => {
      if (selectedId) applyDocument(setAnimationTiming(design(), selectedId, animationId, patch));
    },
    onAddKeyframe: (animationId: string, property: AnimatableProperty, keyframe: Keyframe) => {
      if (selectedId) applyDocument(addKeyframe(design(), selectedId, animationId, property, keyframe));
    },
    // 変更できたかを返す。タイムラインは、時刻を変えられたときだけ選択を新しい時刻へ移す。
    onSetKeyframe: (animationId: string, property: AnimatableProperty, time: number, patch: KeyframePatch): boolean =>
      selectedId !== null && applyDocument(setKeyframe(design(), selectedId, animationId, property, time, patch)),
    onRemoveKeyframe: (animationId: string, property: AnimatableProperty, time: number) => {
      if (selectedId) applyDocument(removeKeyframe(design(), selectedId, animationId, property, time));
    },
  };
}
