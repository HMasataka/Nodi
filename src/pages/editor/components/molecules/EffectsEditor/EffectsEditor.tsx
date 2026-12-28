import { DEFAULT_SHADOW_KIND, DEFAULT_SHADOW_SPREAD, type Shadow, type ShadowKind } from "@/document/types.ts";

import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { Field } from "@/pages/editor/components/atoms/Field";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";

export const DEFAULT_SHADOW: Shadow = { kind: DEFAULT_SHADOW_KIND, color: "#00000029", offsetX: 0, offsetY: 8, blur: 24, spread: DEFAULT_SHADOW_SPREAD };
export const DEFAULT_BLUR = 4;

export type Effects = { shadows: Shadow[]; blur: number };

const KINDS: readonly { value: ShadowKind; label: string }[] = [{ value: "outer", label: "外側" }, { value: "inner", label: "内側" }];

// 見出しの＋で足す効果。影がなければ影、全体ぼかしがなければ全体ぼかし、どちらもあれば影をもう1つ足す。
export function nextEffect(effects: Effects): Partial<Effects> {
  if (effects.shadows.length === 0) return { shadows: [{ ...DEFAULT_SHADOW }] };
  if (effects.blur === 0) return { blur: DEFAULT_BLUR };
  return { shadows: [...effects.shadows, { ...DEFAULT_SHADOW }] };
}

function parseNumber(raw: string, min?: number): number | null {
  const value = Number(raw);
  return raw.trim() !== "" && Number.isFinite(value) && (min === undefined || value >= min) ? value : null;
}

function EffectHeading({ title, onRemove }: { title: string; onRemove(): void }) {
  return <div className="effect-heading">
    <span>{title}</span>
    <IconButton icon="minus" label={`${title}を外す`} onClick={onRemove} />
  </div>;
}

// 1つの影の欄。外側・内側、色、位置、ぼかしと広がり。
function ShadowFields({ shadow, onChange }: { shadow: Shadow; onChange(shadow: Shadow): void }) {
  const number = (key: "offsetX" | "offsetY" | "blur" | "spread", label: string, min?: number, className?: string) => <Field key={key} className={className} label={label}
    type="number" step="any" {...(min === undefined ? {} : { min: String(min) })} value={String(shadow[key])}
    onCommit={(raw) => { const value = parseNumber(raw, min); if (value !== null) onChange({ ...shadow, [key]: value }); }} />;
  return <>
    <Segmented<ShadowKind> label="種類" value={shadow.kind} options={KINDS} onChange={(kind) => onChange({ ...shadow, kind })} />
    <ColorField label="色" value={shadow.color} fallback={DEFAULT_SHADOW.color} onChange={(color) => onChange({ ...shadow, color })} />
    <div className="field-pair">{number("offsetX", "X")}{number("offsetY", "Y")}</div>
    <div className="field-pair">{number("blur", "ぼかし", 0, "is-wider-label")}{number("spread", "広がり", undefined, "is-wider-label")}</div>
  </>;
}

// 効果の節の中身。持っている効果だけを、見出しと外す操作つきで並べる。影は前のものほど上に描く。
export function EffectsEditor({ shadows, blur, onShadows, onBlur }: Effects & { onShadows(shadows: Shadow[]): void; onBlur(blur: number): void }) {
  if (shadows.length === 0 && blur === 0) return null;
  return <div className="effects-editor">
    {shadows.map((shadow, index) => <div key={index} className="effect">
      <EffectHeading title={shadows.length > 1 ? `${OVERRIDE_LABELS.shadows} ${index + 1}` : OVERRIDE_LABELS.shadows} onRemove={() => onShadows(shadows.filter((_, other) => other !== index))} />
      <ShadowFields shadow={shadow} onChange={(next) => onShadows(shadows.map((item, other) => other === index ? next : item))} />
    </div>)}
    {blur > 0 && <div className="effect">
      <EffectHeading title={OVERRIDE_LABELS.blur} onRemove={() => onBlur(0)} />
      <Field className="is-wider-label" label="ぼかし" type="number" min="0" step="any" value={String(blur)}
        onCommit={(raw) => { const value = parseNumber(raw, 0); if (value !== null) onBlur(value); }} />
    </div>}
  </div>;
}
