import { useRef, useState } from "react";

import type { AnimationTimingPatch } from "@/document/commands/index.ts";
import type { Animation, AnimationTrigger } from "@/document/types";

import { Field } from "@/pages/editor/components/atoms/Field";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { RenameInput } from "@/pages/editor/components/atoms/RenameInput";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";

export const TRIGGERS: readonly { value: AnimationTrigger; label: string }[] = [
  { value: "load", label: "読み込み" }, { value: "hover", label: "ホバー" }, { value: "click", label: "クリック" }, { value: "scroll", label: "スクロール" },
];

// アニメーションの全体の長さ。遅延と、長さを繰り返した分を足す。
export function animationLength(animation: Animation): number {
  return animation.delay + animation.duration * animation.repeat;
}

function parseAtLeast(raw: string, min: number, current: number): number | null {
  const value = Number(raw);
  return raw.trim() !== "" && Number.isFinite(value) && value >= min && value !== current ? value : null;
}

type TimelineHeaderProps = {
  animations: readonly Animation[];
  active: Animation | null;
  canAdd: boolean;
  playhead: number;
  playing: boolean;
  // スクロールのトリガーのときの進み具合（0〜1）。渡すと再生の代わりに割合を出す。
  scrollProgress?: number;
  onSelect(id: string): void;
  onAdd(): void;
  onRemove(id: string): void;
  onSetTiming(id: string, patch: AnimationTimingPatch): void;
  onPlay(): void;
  onPause(): void;
  onClose(): void;
};

// タイムラインの見出し。左にアニメーションの切り換え・追加・削除・名前の変更と、トリガー・長さ・遅延・繰り返しを、右に再生と現在時刻と閉じるを並べる。
export function TimelineHeader({ animations, active, canAdd, playhead, playing, scrollProgress, onSelect, onAdd, onRemove, onSetTiming, onPlay, onPause, onClose }: TimelineHeaderProps) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  return <div className="timeline-header">
    <div className="timeline-settings">
      {active && renaming === active.id
        ? <RenameInput ref={nameInput} key={active.id} className="timeline-name" label="アニメーションの名前" value={active.name}
          onDone={(name) => { setRenaming(null); if (name !== null) onSetTiming(active.id, { name }); }} />
        : animations.length > 0 && active
          ? <Segmented label="アニメーション" className="timeline-animations" value={active.id}
            options={animations.map((animation) => ({ value: animation.id, label: animation.name }))} onChange={onSelect} />
          : <span className="timeline-empty">アニメーションはまだありません</span>}
      <IconButton icon="plus" label="アニメーションを追加" disabled={!canAdd} onClick={onAdd} />
      {active && <>
        <IconButton icon="pen" label="名前を変更" pressed={renaming === active.id}
          // 変更中に押したときは、押した時点で欄からフォーカスを移さず、離したときに確定して閉じる。先に閉じると、このクリックでまた開く。
          onMouseDown={(event) => { if (renaming === active.id) event.preventDefault(); }}
          onClick={() => { if (renaming === active.id) nameInput.current?.blur(); else setRenaming(active.id); }} />
        <IconButton icon="trash" label="アニメーションを削除" onClick={() => onRemove(active.id)} />
        <span className="timeline-divider" aria-hidden="true" />
        <SelectField<AnimationTrigger> className="is-wider-label timeline-trigger" label="トリガー" value={active.trigger} options={TRIGGERS}
          onChange={(trigger) => onSetTiming(active.id, { trigger })} />
        <Field className="is-wide-label timeline-number" label="長さ" type="number" min="1" step="any" value={String(active.duration)}
          onCommit={(raw) => { const duration = parseAtLeast(raw, 1, active.duration); if (duration !== null) onSetTiming(active.id, { duration }); }} />
        <Field className="is-wide-label timeline-number" label="遅延" type="number" min="0" step="any" value={String(active.delay)}
          onCommit={(raw) => { const delay = parseAtLeast(raw, 0, active.delay); if (delay !== null) onSetTiming(active.id, { delay }); }} />
        <Field className="is-wider-label timeline-number" label="繰り返し" type="number" min="1" step="1" value={String(active.repeat)}
          onCommit={(raw) => { const repeat = parseAtLeast(raw, 1, active.repeat); if (repeat !== null) onSetTiming(active.id, { repeat }); }} />
      </>}
    </div>
    <div className="timeline-playback">
      {scrollProgress !== undefined ? <>
        <span className="timeline-scroll-label">スクロール</span>
        <span className="timeline-scroll-value">{Math.round(scrollProgress * 100)}%</span>
      </> : <>
        <IconButton icon="play" label={playing ? "停止" : "再生"} pressed={playing} disabled={!active} onClick={playing ? onPause : onPlay} />
        <span className="timeline-time">{Math.round(playhead)} / {active ? Math.round(animationLength(active)) : 0} ms</span>
      </>}
      <IconButton icon="close" label="タイムラインを閉じる" onClick={onClose} />
    </div>
  </div>;
}
