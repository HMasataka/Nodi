import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import type { DocumentNode, InteractionAction } from "@/document/types";

const FRAME_PREFIX = "frame:";

function clickValue(action: InteractionAction | undefined): string {
  if (!action) return "";
  return action.type === "navigate" ? `${FRAME_PREFIX}${action.frameId}` : action.type;
}

function clickAction(value: string): InteractionAction | null {
  if (value.startsWith(FRAME_PREFIX)) return { type: "navigate", frameId: value.slice(FRAME_PREFIX.length) };
  return value === "back" || value === "none" ? { type: value } : null;
}

/** 操作で起きること。インスタンスでは、定義のルートに指定があれば、それに従うか打ち消すかも選べる。 */
export function InteractionsSection({ node, destinations = [], components, onInteractions }: Pick<InspectorProps, "destinations" | "components"> & Required<Pick<InspectorProps, "onInteractions">> & { node: DocumentNode }) {
  const definition = node.type === "instance" ? components?.find((component) => component.id === node.componentRef)?.node : undefined;
  const nothing = definition?.interactions?.click ? [{ value: "", label: "定義のまま" }, { value: "none", label: "なし" }] : [{ value: "", label: "なし" }];
  return <Section id="interactions" title={OVERRIDE_LABELS.interactions} resetPaths={["interactions"]}>
    <SelectField<string> className="is-wider-label" label="クリック" value={clickValue(node.interactions?.click)}
      options={[...nothing, { value: "back", label: "前の画面に戻る" }, ...destinations.map((frame) => ({ value: `${FRAME_PREFIX}${frame.id}`, label: frame.name }))]}
      onChange={(value) => onInteractions({ click: clickAction(value) })} />
  </Section>;
}
