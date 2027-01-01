import type { BlurPatch } from "@/document/commands/index.ts";
import { DEFAULT_SHADOW_KIND, DEFAULT_SHADOW_SPREAD, type Grain, MAX_GRAIN_SIZE, MIN_GRAIN_SIZE, type Shadow, type ShadowKind } from "@/document/types.ts";

import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";

/** @internal */
export const DEFAULT_SHADOW: Shadow = { kind: DEFAULT_SHADOW_KIND, color: "#00000029", offsetX: 0, offsetY: 8, blur: 24, spread: DEFAULT_SHADOW_SPREAD };
/** @internal */
export const DEFAULT_BLUR = 4;
/** @internal */
export const DEFAULT_GRAIN: Grain = { size: 1, amount: 0.2 };

export type Effects = { shadows: Shadow[]; blur: number; grain?: Grain };

type BlurTarget = "blur" | "backdropBlur";
const BLUR_TARGETS: readonly { value: BlurTarget; label: string }[] = [{ value: "blur", label: "全体" }, { value: "backdropBlur", label: "背景" }];
const KINDS: readonly { value: ShadowKind; label: string }[] = [{ value: "outer", label: "外側" }, { value: "inner", label: "内側" }];

// 見出しの＋で足す効果。影がなければ影、全体ぼかしがなければ全体ぼかし、ノイズがなければノイズ、すべてあれば影をもう1つ足す。
export function nextEffect(effects: Effects): Partial<Effects> {
  if (effects.shadows.length === 0) return { shadows: [{ ...DEFAULT_SHADOW }] };
  if (effects.blur === 0) return { blur: DEFAULT_BLUR };
  if (!effects.grain) return { grain: { ...DEFAULT_GRAIN } };
  return { shadows: [...effects.shadows, { ...DEFAULT_SHADOW }] };
}

function EffectHeading({ title, onRemove }: { title: string; onRemove(): void }) {
  return <div className="effect-heading">
    <span>{title}</span>
    <IconButton size="small" icon="minus" label={`${title}を外す`} onClick={onRemove} />
  </div>;
}

// 1つの影の欄。外側・内側、色、位置、ぼかしと広がり。
function ShadowFields({ shadow, onChange }: { shadow: Shadow; onChange(shadow: Shadow): void }) {
  const number = (key: "offsetX" | "offsetY" | "blur" | "spread", label: string, min?: number, className?: string) => <NumberField key={key} className={className} label={label}
    range={{ min }} value={shadow[key]} onCommit={(value) => onChange({ ...shadow, [key]: value })} />;
  return <>
    <Segmented<ShadowKind> label="種類" value={shadow.kind} options={KINDS} onChange={(kind) => onChange({ ...shadow, kind })} />
    <ColorField label="色" value={shadow.color} fallback={DEFAULT_SHADOW.color} onChange={(color) => onChange({ ...shadow, color })} />
    <div className="field-pair">{number("offsetX", "X")}{number("offsetY", "Y")}</div>
    <div className="field-pair">{number("blur", "ぼかし", 0, "is-wider-label")}{number("spread", "広がり", undefined, "is-wider-label")}</div>
  </>;
}

// 1つのぼかしの欄。`switchable` なら、同じ量のまま全体と背景を切り換えられる。
function BlurFields({ target, value, switchable, onBlurs }: { target: BlurTarget; value: number; switchable: boolean; onBlurs(patch: BlurPatch): void }) {
  return <div className="effect">
    <EffectHeading title={OVERRIDE_LABELS[target]} onRemove={() => onBlurs({ [target]: 0 })} />
    {switchable && <Segmented<BlurTarget> label="ぼかす対象" value={target} options={BLUR_TARGETS} onChange={(next) => onBlurs({ blur: 0, backdropBlur: 0, [next]: value })} />}
    <NumberField className="is-wider-label" label="ぼかし" range={{ min: 0 }} value={value} onCommit={(next) => onBlurs({ [target]: next })} />
  </div>;
}

// 効果の節の中身。持っている効果だけを、見出しと外す操作つきで並べる。影は前のものほど上に描く。`backdropBlur` は、背景をぼかせない要素では渡さない。
export function EffectsEditor({ shadows, blur, backdropBlur, grain, onShadows, onBlurs, onGrain }: Effects & { backdropBlur?: number; onShadows(shadows: Shadow[]): void; onBlurs(patch: BlurPatch): void; onGrain(grain: Grain | null): void }) {
  if (shadows.length === 0 && blur === 0 && !backdropBlur && !grain) return null;
  return <div className="effects-editor">
    {shadows.map((shadow, index) => <div key={index} className="effect">
      <EffectHeading title={shadows.length > 1 ? `${OVERRIDE_LABELS.shadows} ${index + 1}` : OVERRIDE_LABELS.shadows} onRemove={() => onShadows(shadows.filter((_, other) => other !== index))} />
      <ShadowFields shadow={shadow} onChange={(next) => onShadows(shadows.map((item, other) => other === index ? next : item))} />
    </div>)}
    {blur > 0 && <BlurFields target="blur" value={blur} switchable={backdropBlur === 0} onBlurs={onBlurs} />}
    {!!backdropBlur && <BlurFields target="backdropBlur" value={backdropBlur} switchable={blur === 0} onBlurs={onBlurs} />}
    {grain && <div className="effect">
      <EffectHeading title={OVERRIDE_LABELS.grain} onRemove={() => onGrain(null)} />
      <div className="field-pair">
        <NumberField className="is-wide-label" label="粒" range={{ min: MIN_GRAIN_SIZE, max: MAX_GRAIN_SIZE }} value={grain.size} onCommit={(size) => onGrain({ ...grain, size })} />
        <NumberField className="is-wide-label" label="濃さ" percent range={{ above: 0, max: 100 }} value={grain.amount} onCommit={(amount) => onGrain({ ...grain, amount })} />
      </div>
    </div>}
  </div>;
}
