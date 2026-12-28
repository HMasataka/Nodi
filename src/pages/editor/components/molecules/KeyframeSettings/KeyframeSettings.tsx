import { type Easing, EASINGS, type Keyframe } from "@/document/types";

import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";

const EASING_OPTIONS = EASINGS.map((easing) => ({ value: easing, label: easing }));

type KeyframeSettingsProps = {
  keyframe: Keyframe | null;
  canAdd: boolean;
  onTime(time: number): void;
  onValue(value: number): void;
  onEasing(easing: Easing): void;
  onAdd(): void;
  onRemove(): void;
};

// タイムラインの下端の行。選んだキーフレームの時刻・値・イージングと、再生位置へのキーフレームの追加・削除を並べる。
export function KeyframeSettings({ keyframe, canAdd, onTime, onValue, onEasing, onAdd, onRemove }: KeyframeSettingsProps) {
  return <div className="keyframe-settings">
    <span className="keyframe-settings-title">キーフレーム</span>
    {keyframe ? <>
      <NumberField className="is-wide-label keyframe-settings-time" label="時刻" range={{ min: 0 }} value={keyframe.time} onCommit={onTime} />
      <NumberField className="keyframe-settings-value" label="値" value={keyframe.value} onCommit={onValue} />
      <Segmented<Easing> label="イージング" className="keyframe-settings-easing" value={keyframe.easing} options={EASING_OPTIONS} onChange={onEasing} />
    </> : <span className="keyframe-settings-empty">トラックのキーフレームを選ぶと編集できます</span>}
    <IconButton icon="keyframeAdd" label="再生位置にキーフレームを追加" disabled={!canAdd} onClick={onAdd} />
    <IconButton icon="trash" label="キーフレームを削除" disabled={!keyframe} onClick={onRemove} />
  </div>;
}
