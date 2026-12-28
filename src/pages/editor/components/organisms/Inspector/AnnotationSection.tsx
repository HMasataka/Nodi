import type { RefObject } from "react";

import { AnnotationEditor } from "@/pages/editor/components/molecules/AnnotationEditor";
import type { DocumentNode } from "@/document/types";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { OVERRIDE_LABELS } from "@/pages/editor/overrideLabels.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";

// 注記は名前と一緒に読めるよう、見出しの直下に置く。
export function AnnotationSection({ node, editing, editorRef, onAnnotation, onClose }: { node: DocumentNode; editing: boolean; editorRef: RefObject<HTMLTextAreaElement | null>;
  onAnnotation(annotation: string | null): void; onClose(): void }) {
  return <Section id="annotation" title={OVERRIDE_LABELS.annotation}
    action={node.annotation === undefined && editing ? undefined : { kind: "remove", label: "注記を外す", onClick: () => { onClose(); if (node.annotation !== undefined) onAnnotation(null); } }}>
    <Overridable paths={["annotation"]}>
      <div onBlur={onClose}>
        <AnnotationEditor ref={editorRef} annotation={node.annotation ?? null} autoFocus={!editing && node.annotation === undefined} onCommit={onAnnotation} />
      </div>
    </Overridable>
  </Section>;
}
