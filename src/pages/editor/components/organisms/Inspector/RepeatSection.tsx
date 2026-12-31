import { Button } from "@/pages/editor/components/atoms/Button";
import { Checkbox } from "@/pages/editor/components/atoms/Checkbox";
import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { Field } from "@/pages/editor/components/atoms/Field";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { overrideLabel } from "@/pages/editor/overrideLabels.ts";
import { overrideTargets } from "@/pages/editor/components/molecules/InstanceOverrides";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import { applyOverride, valueAt } from "@/document/overrides.ts";
import type { Color, ComponentDefinition, FrameNode, Repeat, RepeatField, RepeatValue } from "@/document/types";
import { findVariant, variantLabel } from "@/document/instances.ts";
import { repeatAttributes, repeatPath } from "@/document/repeat.ts";

const NEW_REPEAT_ROWS = 3;

/** 項目の入れ先に選べる場所。`value` は、行に値がないときに描く定義の値。 */
interface Place { id: string; label: string; field: Omit<RepeatField, "name">; value: unknown; variants?: ComponentDefinition }

const placeId = ({ target, attribute }: Omit<RepeatField, "name">) => `${attribute} ${target ?? ""}`;

function repeatPlaces(component: ComponentDefinition, components: readonly ComponentDefinition[]): Place[] {
  const own: Place[] = component.variants ? [{ id: placeId({ attribute: "variant" }), label: "組み合わせ", field: { attribute: "variant" }, value: undefined, variants: component }] : [];
  return [...own, ...overrideTargets(component.node, components).slice(1).flatMap(({ key, label, node, inner }) => {
    const shown = applyOverride(node, inner);
    const variants = node.type === "instance" ? components.find((item) => item.id === node.componentRef) : undefined;
    return repeatAttributes(node.type).filter((attribute) => attribute !== "variant" || variants?.variants).map((attribute): Place => {
      const path = repeatPath(node.type, attribute);
      return { id: placeId({ target: key, attribute }), label: `${label}：${overrideLabel(path, node.type)}`, field: { target: key, attribute }, value: valueAt(shown, path), variants };
    });
  })];
}

function uniqueName(label: string, fields: readonly RepeatField[]): string {
  const names = new Set(fields.map((field) => field.name));
  let name = label;
  for (let number = 2; names.has(name); number += 1) name = `${label} ${number}`;
  return name;
}

// 行の値の1つを、入れる属性に合わせた欄で編集する。
function ValueField({ name, place, value, onChange }: { name: string; place: Place; value: RepeatValue | undefined; onChange(value: RepeatValue): void }) {
  const shown = value === undefined ? place.value : value;
  switch (place.field.attribute) {
    case "content": return <Field className="is-wide-label" label={name} title={name} value={String(shown)} onCommit={onChange} />;
    case "visible": return <Checkbox label={name} checked={shown === true} onChange={onChange} />;
    // グラデーションと模様は、いまの色を持たないので黒から選び直す。
    case "fill": return <ColorField label={name} value={typeof shown === "string" || (shown as { type?: string } | null)?.type === "palette" ? shown as Color : null} fallback="#000000" onChange={onChange} />;
    case "variant": {
      const variants = place.variants?.variants ?? [];
      const selected = findVariant(variants, shown as Record<string, string> | undefined);
      return <SelectField<string> className="is-wide-label" label={name} value={String(selected ? variants.indexOf(selected) : 0)} onChange={(index) => onChange(variants[Number(index)].values)}
        options={variants.map((variant, index) => ({ value: String(index), label: variantLabel(place.variants?.properties, variant.values) }))} />;
    }
  }
}

function RepeatEditor({ repeat, component, components, onChange }: { repeat: Repeat; component: ComponentDefinition; components: readonly ComponentDefinition[]; onChange(repeat: Repeat): void }) {
  const places = repeatPlaces(component, components);
  const placeOf = (field: RepeatField) => places.find((place) => place.id === placeId(field));
  const free = places.filter((place) => !repeat.fields.some((field) => placeId(field) === place.id));
  const replaceRow = (index: number, row: Repeat["rows"][number]) => onChange({ ...repeat, rows: repeat.rows.map((item, position) => position === index ? row : item) });
  return <>
    {repeat.fields.map((field) => <div key={field.name} className="effect-heading">
      <span>{field.name}</span>
      <IconButton size="small" icon="minus" label={`${field.name}を項目から外す`} onClick={() => onChange({ ...repeat, fields: repeat.fields.filter((item) => item !== field),
        rows: repeat.rows.map(({ [field.name]: _removed, ...row }) => row) })} />
    </div>)}
    {free.length > 0 && <SelectField<string> label="項目" value="" options={[{ value: "", label: "追加…" }, ...free.map(({ id, label }) => ({ value: id, label }))]} onChange={(id) => {
      const place = free.find((item) => item.id === id);
      if (place) onChange({ ...repeat, fields: [...repeat.fields, { name: uniqueName(place.label, repeat.fields), ...place.field }] });
    }} />}
    {/* 行は ID を持たず、並びの番号で指す。 */}
    {repeat.rows.map((row, index) => <div key={index} className="repeat-row" role="group" aria-label={`${index + 1}行目`}>
      <div className="effect-heading">
        <span>{index + 1}</span>
        <IconButton size="small" icon="minus" label={`${index + 1}行目を外す`} onClick={() => onChange({ ...repeat, rows: repeat.rows.filter((_, position) => position !== index) })} />
      </div>
      {repeat.fields.map((field) => {
        const place = placeOf(field);
        return place && <ValueField key={field.name} name={field.name} place={place} value={row[field.name]} onChange={(value) => replaceRow(index, { ...row, [field.name]: value })} />;
      })}
    </div>)}
    <Button onClick={() => onChange({ ...repeat, rows: [...repeat.rows, { ...repeat.rows[repeat.rows.length - 1] }] })}>行を追加</Button>
  </>;
}

// フレームの「繰り返し」の節。コンポーネントを選び、項目の入れ先と行の値を並べる。
export function RepeatSection({ node, components = [], onRepeat, onExpandRepeat }: Pick<InspectorProps, "components" | "onRepeat" | "onExpandRepeat"> & { node: FrameNode }) {
  const { repeat } = node;
  if (!onRepeat || (!repeat && components.length === 0)) return null;
  const component = repeat && components.find((item) => item.id === repeat.componentRef);
  const start = (componentRef: string, rows: number) => onRepeat({ componentRef, fields: [], rows: Array.from({ length: rows }, () => ({})) });
  return <Section id="repeat" title="繰り返し" action={repeat ? { kind: "remove", label: "繰り返しを外す", onClick: () => onRepeat(null) }
    : { kind: "add", label: "繰り返しを足す", onClick: () => start(components[0].id, NEW_REPEAT_ROWS) }}>
    {repeat && <div className="repeat-editor">
      <SelectField<string> className="is-wide-label" label="コンポーネント" value={repeat.componentRef} onChange={(id) => start(id, repeat.rows.length)} options={components.map(({ id, name }) => ({ value: id, label: name }))} />
      {component && <RepeatEditor repeat={repeat} component={component} components={components} onChange={onRepeat} />}
      <Button onClick={onExpandRepeat}>切り離す</Button>
    </div>}
  </Section>;
}
