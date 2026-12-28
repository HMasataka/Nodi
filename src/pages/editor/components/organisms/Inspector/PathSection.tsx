import { Icon } from "@/pages/editor/components/atoms/Icon";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import type { PathFillRule, PathNode } from "@/document/types";

const FILL_RULES: readonly { value: PathFillRule; label: string }[] = [{ value: "nonzero", label: "非ゼロ" }, { value: "evenodd", label: "偶奇" }];

// パスの、点と塗り方の節。点の編集は下位の画面で開く。
export function PathSection({ node, onPath, onOpenPoints }: Pick<InspectorProps, "onPath"> & { node: PathNode; onOpenPoints(): void }) {
  return <Section id="path" title="パス">
    <Overridable paths={["commands"]}>
      <button type="button" className="link-row" onClick={onOpenPoints}>
        <span>点を編集</span><span className="link-row-note">{node.commands.filter((command) => command.kind !== "close").length} 点</span><Icon name="pen" />
      </button>
    </Overridable>
    <Overridable paths={["fillRule"]}>
      <Segmented<PathFillRule> label={OVERRIDE_LABELS.fillRule} value={node.fillRule} options={FILL_RULES} onChange={(fillRule) => onPath({ fillRule })} />
    </Overridable>
  </Section>;
}
