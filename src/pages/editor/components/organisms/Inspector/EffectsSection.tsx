import type { DocumentNode } from "@/document/types";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { EffectsEditor, nextEffect } from "@/pages/editor/components/molecules/EffectsEditor";

// 影・ぼかし・ノイズの節。＋を押すと、まだ使っていない効果を足す。
export function EffectsSection({ node, onShadows, onBlur, onGrain }: Pick<InspectorProps, "onShadows" | "onBlur" | "onGrain"> & { node: DocumentNode }) {
  const added = nextEffect({ shadows: node.shadows, blur: node.blur, grain: node.grain });
  return <Section id="effects" title="効果" resetPaths={["shadows", "blur", "grain"]} action={{ kind: "add", label: "効果を追加", onClick: () => {
    if (added.shadows) onShadows(added.shadows);
    else if (added.blur !== undefined) onBlur(added.blur);
    else if (added.grain) onGrain(added.grain);
  } }}>
    <EffectsEditor shadows={node.shadows} blur={node.blur} grain={node.grain} onShadows={onShadows} onBlur={onBlur} onGrain={onGrain} />
  </Section>;
}
