import type { DocumentNode } from "@/document/types";

import { blurOnEnter } from "@/pages/editor/components/atoms/Field";
import { useDraft } from "@/pages/editor/hooks/useDraft.ts";

export function NameEditor({ node, onRename }: { node: DocumentNode; onRename(name: string): void }) {
  return <input id="node-name" className="name-input" {...useDraft(node.name, onRename)} onKeyDown={blurOnEnter} spellCheck={false} />;
}
