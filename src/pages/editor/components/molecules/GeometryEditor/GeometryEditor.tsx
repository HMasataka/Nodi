import type { DocumentNode, Geometry } from "@/document/types";

import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";

const FIELDS: readonly (readonly [keyof Geometry, keyof Geometry])[] = [["x", "y"], ["width", "height"]];

// X・Y・W・H を2列で並べる。
export function GeometryEditor({ node, onChange }: { node: DocumentNode; onChange(geometry: Geometry): void }) {
  const geometry: Geometry = { x: node.x, y: node.y, width: node.width, height: node.height };
  return <>
    {FIELDS.map((row) => <div key={row[0]} className="field-pair">
      {row.map((key) => <Overridable key={key} paths={[key]}>
        <NumberField label={OVERRIDE_LABELS[key]} value={node[key]} onCommit={(value) => onChange({ ...geometry, [key]: value })} />
      </Overridable>)}
    </div>)}
  </>;
}
