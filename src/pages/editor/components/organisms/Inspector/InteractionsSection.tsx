import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { sameValue } from "@/document/sameValue.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import { variantLabel } from "@/document/instances.ts";
import { definitionInteractionPlaces, placedInteraction } from "@/document/interactions.ts";
import type { DocumentNode, InteractionAction, VariantAction } from "@/document/types";

interface ActionOption<A extends InteractionAction> { label: string; action: A | null }

/** きっかけ1つの欄。値は選択肢の番号。一覧にない指定（入れ子のフレームへの切り替えなど）は、どれも選んでいない表示にする。 */
function TriggerField<A extends InteractionAction>({ label, action, options, onChange }: { label: string; action: A | undefined; options: readonly ActionOption<A>[]; onChange(action: A | null): void }) {
  const current = options.findIndex((option) => sameValue(option.action, action ?? null));
  return <SelectField<string> className="is-wider-label" label={label} value={current < 0 ? "" : String(current)}
    options={[...(current < 0 ? [{ value: "", label: "ほかの指定", disabled: true }] : []), ...options.map((option, index) => ({ value: String(index), label: option.label }))]}
    onChange={(value) => onChange(options[Number(value)].action)} />;
}

/** 操作で起きること。インスタンスでは、定義のルートに指定があれば、それに従うか打ち消すかも選べる。状態は、組み合わせを持つコンポーネントでだけ選べる。 */
export function InteractionsSection({ node, editing, destinations = [], components = [], onInteractions }: Pick<InspectorProps, "destinations" | "components"> & Required<Pick<InspectorProps, "onInteractions">> & { node: DocumentNode; editing: boolean }) {
  const inherited = node.type === "instance" ? components.find((component) => component.id === node.componentRef)?.node.interactions : undefined;
  const place = editing ? definitionInteractionPlaces(components).get(node.id) : placedInteraction(node);
  const component = components.find(({ id }) => id === place?.componentId);
  const states = (component?.variants ?? []).map(({ values }): { label: string; action: VariantAction } => ({ label: variantLabel(component?.properties, values), action: { type: "variant", values } }));
  const nothing = (trigger: "hover" | "click") => inherited?.[trigger] ? [{ label: "定義のまま", action: null }, { label: "なし", action: { type: "none" as const } }] : [{ label: "なし", action: null }];
  return <Section id="interactions" title={OVERRIDE_LABELS.interactions} resetPaths={["interactions"]}>
    {states.length > 0 && <TriggerField label="ホバー" action={node.interactions?.hover} options={[...nothing("hover"), ...states]} onChange={(hover) => onInteractions({ hover })} />}
    <TriggerField<InteractionAction> label="クリック" action={node.interactions?.click}
      options={[...nothing("click"), ...states, { label: "前の画面に戻る", action: { type: "back" } }, ...destinations.map((frame) => ({ label: frame.name, action: { type: "navigate" as const, frameId: frame.id } }))]}
      onChange={(click) => onInteractions({ click })} />
  </Section>;
}
