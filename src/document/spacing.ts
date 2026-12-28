import { documentNodes } from "@/document/documentNodes.ts";
import { documentOverrides } from "@/document/overrides.ts";
import { uniformPadding } from "@/document/padding.ts";
import type { Document, DocumentNode, FrameNode, Padding } from "@/document/types.ts";

export function resolvedGap(document: Document, frame: FrameNode): number {
  const token = frame.gapRef === undefined ? undefined : document.spacing.find(({ id }) => id === frame.gapRef);
  return token?.value ?? frame.gap;
}

/** 共通余白を参照しているときは、その値を4辺に使う。 */
export function resolvedPadding(document: Document, frame: FrameNode): Padding {
  const token = frame.paddingRef === undefined ? undefined : document.spacing.find(({ id }) => id === frame.paddingRef);
  return token ? uniformPadding(token.value) : frame.padding;
}

// The layout engine receives a transient document with concrete values. The source document
// retains stable references so editor, PNG and MCP read the same definition after a rename.
export function resolveDocumentSpacing(document: Document): Document {
  function resolve(node: DocumentNode): DocumentNode {
    if (node.type !== "frame") return node;
    return { ...node, padding: resolvedPadding(document, node), gap: resolvedGap(document, node),
      children: node.children.map(resolve) };
  }
  return { ...document, children: document.children.map(resolve) };
}

/** 共通余白を参照している箇所（インスタンスの上書きと組み合わせの差分を含む）の数。 */
export function spacingTokenUsage(document: Document, id: string): number {
  const references = (item: { paddingRef?: unknown; gapRef?: unknown }) => Number(item.paddingRef === id) + Number(item.gapRef === id);
  return documentNodes(document).reduce((sum, node) => sum + (node.type === "frame" ? references(node) : 0), 0)
    + documentOverrides(document).reduce((sum, { override }) => sum + references(override), 0);
}
