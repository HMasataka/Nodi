import type { Ref } from "react";

import type { DocumentNode } from "@/document/types";

import { blurOnEnter } from "@/pages/editor/components/atoms/Field";
import { useDraft } from "@/pages/editor/hooks/useDraft.ts";

export function NameEditor({ node, onRename, ref }: { node: DocumentNode; onRename(name: string): void; ref?: Ref<HTMLInputElement> }) {
  return <input ref={ref} id="node-name" className="name-input" {...useDraft(node.name, onRename)} onKeyDown={blurOnEnter} spellCheck={false} />;
}
