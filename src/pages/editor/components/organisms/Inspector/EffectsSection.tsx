import type { DocumentNode } from "@/document/types";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { EffectsEditor, nextEffect } from "@/pages/editor/components/molecules/EffectsEditor";

// 影とぼかしの節。＋を押すと、まだ使っていない効果を足す。
export function EffectsSection({ node, onShadows, onBlur }: Pick<InspectorProps, "onShadows" | "onBlur"> & { node: DocumentNode }) {
  const added = nextEffect({ shadows: node.shadows, blur: node.blur });
  return <Section id="effects" title="効果" resetPaths={["shadows", "blur"]} action={{ kind: "add", label: "効果を追加", onClick: () => {
    if (added.shadows) onShadows(added.shadows);
    else if (added.blur !== undefined) onBlur(added.blur);
  } }}>
    <EffectsEditor shadows={node.shadows} blur={node.blur} onShadows={onShadows} onBlur={onBlur} />
  </Section>;
}
