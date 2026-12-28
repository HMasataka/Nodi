import { Checkbox } from "@/pages/editor/components/atoms/Checkbox";
import { GeometryEditor } from "@/pages/editor/components/molecules/GeometryEditor";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import type { NotePatch } from "@/document/commands/index.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { useDraft } from "@/pages/editor/hooks/useDraft.ts";
import type { Geometry, NoteNode } from "@/document/types";

// メモの本文と書き出しの扱い。本文は入力欄から離れたときに確定する。
function NoteFields({ node, onNote }: { node: NoteNode; onNote(patch: NotePatch): void }) {
  const draft = useDraft(node.content, (content) => onNote({ content }));
  return <>
    <textarea className="content-editor" {...draft} data-note-content aria-label="メモの本文" placeholder="メモを入力" />
    <Checkbox label="PNG 書き出しに含める" checked={node.exportable} onChange={(exportable) => onNote({ exportable })} />
  </>;
}

// メモはデザインの要素ではないので、位置とサイズとメモの節だけを出す。高さは本文に合わせる。
export function NoteSections({ node, shown, onGeometry, onNote }: Pick<InspectorProps, "onGeometry" | "onNote"> & { node: NoteNode; shown: Geometry }) {
  return <>
    <Section id="geometry" title="位置とサイズ">
      <GeometryEditor node={{ ...node, ...shown }} onChange={(geometry) => onGeometry(geometry, shown)} />
    </Section>
    <Section id="note" title="メモ">
      <NoteFields node={node} onNote={(patch) => onNote?.(patch)} />
    </Section>
  </>;
}
