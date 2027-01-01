import { collectNodes } from "@/document/documentNodes.ts";
import type { AnimatableProperty, Animation, AnimationTrigger, Document, DocumentNode, Easing, FrameNode, Keyframe } from "@/document/types.ts";

/** アニメーションが時刻 `t` に与える属性値。対象外の属性は含まれない。 */
export type AnimatedValues = Partial<Record<AnimatableProperty, number>>;

/** 要素の操作状態。ホバー中・クリック済みの要素 ID を保持する。 */
export interface InteractionState {
  hoveredIds: ReadonlySet<string>;
  clickedIds: ReadonlySet<string>;
}

/** 要素が操作状態に応じて再生すべきトリガー。`load` は常に含む。 */
export function activeAnimationTriggers(node: DocumentNode, state: InteractionState): ReadonlySet<AnimationTrigger> {
  const triggers = new Set<AnimationTrigger>(["load"]);
  if (state.hoveredIds.has(node.id)) triggers.add("hover");
  if (state.clickedIds.has(node.id)) triggers.add("click");
  return triggers;
}

export type TriggerResolver = (node: DocumentNode) => ReadonlySet<AnimationTrigger>;

function ease(easing: Easing, progress: number): number {
  switch (easing) {
    case "linear": return progress;
    case "ease-in": return progress * progress;
    case "ease-out": return 1 - (1 - progress) * (1 - progress);
    case "ease-in-out": return progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
    case "hold": return progress < 1 ? 0 : 1;
  }
}

function interpolateTrack(keyframes: Keyframe[], localTime: number): number {
  const first = keyframes[0];
  const last = keyframes[keyframes.length - 1];
  if (localTime <= first.time) return first.value;
  if (localTime >= last.time) return last.value;
  for (let index = 0; index < keyframes.length - 1; index++) {
    const from = keyframes[index];
    const to = keyframes[index + 1];
    if (localTime >= from.time && localTime <= to.time) {
      const span = to.time - from.time;
      const progress = span === 0 ? 1 : (localTime - from.time) / span;
      return from.value + (to.value - from.value) * ease(from.easing, progress);
    }
  }
  return last.value;
}

function lastValue(keyframes: Keyframe[]): number {
  return keyframes[keyframes.length - 1].value;
}

/**
 * キーフレーム・時間・遅延・緩急・繰り返しから、任意の時刻 `timeMs` における各属性の値を返す。
 * 遅延前は空オブジェクト（元の属性値を使う）、繰り返し完了後は最終キーフレームの値を保持する。
 */
export function evaluateAnimation(animation: Animation, timeMs: number): AnimatedValues {
  const local = timeMs - animation.delay;
  if (local < 0) return {};
  const period = animation.duration;
  const total = period * animation.repeat;
  const result: AnimatedValues = {};
  if (local >= total) {
    for (const track of animation.tracks) result[track.property] = lastValue(track.keyframes);
    return result;
  }
  const iterationTime = local % period;
  for (const track of animation.tracks) result[track.property] = interpolateTrack(track.keyframes, iterationTime);
  return result;
}

/**
 * スクロール量（進行度 0〜1）をアニメーションの時間軸に対応付けて評価する。
 * 進行度 0 は開始、1 は繰り返し完了時点に相当する。
 * @internal
 */
export function evaluateScrollAnimation(animation: Animation, progress: number): AnimatedValues {
  const clamped = Math.max(0, Math.min(1, progress));
  return evaluateAnimation(animation, animation.delay + clamped * animation.duration * animation.repeat);
}

// 要素の `triggers` のアニメーションの値を `evaluate` で求め、文書のすべての要素に当てる。`scale` は要素の属性として未対応のため反映しない。
function withAnimatedValues(document: Document, triggers: TriggerResolver | undefined, evaluate: (animation: Animation, node: DocumentNode) => AnimatedValues): Document {
  function applyNode(node: DocumentNode): DocumentNode {
    const active = triggers?.(node);
    const values: AnimatedValues = {};
    for (const animation of node.animations) if (!active || active.has(animation.trigger)) Object.assign(values, evaluate(animation, node));
    const { scale: _scale, ...attributes } = values;
    return node.type === "frame"
      ? { ...node, ...attributes, children: node.children.map(applyNode) }
      : { ...node, ...attributes };
  }
  return { ...document, children: document.children.map(applyNode) };
}

/**
 * 文書の各要素に時刻 `timeMs` のアニメーション値を適用した文書を返す。入力は変更しない。
 * 位置・回転・不透明度を上書きする。
 * `resolveTriggers` を渡すと、その要素で再生するトリガーだけに絞り込む（既定は全トリガー）。
 */
export function applyAnimations(document: Document, timeMs: number, resolveTriggers?: TriggerResolver): Document {
  return withAnimatedValues(document, resolveTriggers, (animation) => evaluateAnimation(animation, timeMs));
}

/** 要素のきっかけが起きた時刻。まだ起きていなければ undefined。 */
export type StartResolver = (node: DocumentNode, trigger: AnimationTrigger) => number | undefined;

/**
 * きっかけが起きた時刻から数えた値を、フレームとその中の要素に当てる。きっかけが起きていないアニメーションは当てない。
 * スクロール連動は進み具合 `scrollProgress` の値を当て、null なら当てない。
 */
export function applyStartedAnimations(frame: FrameNode, timeMs: number, startOf: StartResolver, scrollProgress: number | null): FrameNode {
  return withAnimatedValues({ version: 1, children: [frame], components: [], palette: [], spacing: [] }, undefined, (animation, node) => {
    if (animation.trigger === "scroll") return scrollProgress === null ? {} : evaluateScrollAnimation(animation, scrollProgress);
    const start = startOf(node, animation.trigger);
    return start === undefined ? {} : evaluateAnimation(animation, timeMs - start);
  }).children[0] as FrameNode;
}

/** きっかけが起きたアニメーションが、すべて終わる時刻。 */
export function lastAnimationEnd(frame: FrameNode, startOf: StartResolver): number {
  return Math.max(0, ...collectNodes([frame]).flatMap((node) => node.animations.map((animation) => {
    const start = startOf(node, animation.trigger);
    return start === undefined ? 0 : start + animation.delay + animation.duration * animation.repeat;
  })));
}

const SCROLL_TRIGGERS: ReadonlySet<AnimationTrigger> = new Set(["scroll"]);

/**
 * スクロール連動（trigger: scroll）のアニメーションだけを進行度 `progress` で適用した文書を返す。
 */
export function applyScrollAnimations(document: Document, progress: number): Document {
  return withAnimatedValues(document, () => SCROLL_TRIGGERS, (animation) => evaluateScrollAnimation(animation, progress));
}
