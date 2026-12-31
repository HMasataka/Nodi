import { Result } from "@praha/byethrow";

import type { OverrideValidator } from "@/document/overrides.ts";
import { paletteReferenceIssue } from "@/document/colorRef.ts";
import { usedNodeIds } from "@/document/commands/naming.ts";
import { copyTree, findNode, updateNode } from "@/document/commands/tree.ts";
import type { Document, DocumentNode, FrameNode, Repeat } from "@/document/types.ts";
import { repeatCells, repeatIssue, rowVariant } from "@/document/repeat.ts";
import { repeatedInstances, variantSelectionIssue } from "@/document/instances.ts";

function frameOf(document: Document, id: string): Result.Result<FrameNode, Error> {
  const node = findNode(document, id);
  return node?.type === "frame" ? Result.succeed(node) : Result.fail(new Error(`フレームが見つかりません: ${id}`));
}

function withoutRepeat({ repeat: _removed, ...frame }: FrameNode): FrameNode {
  return frame;
}

function valueIssue(document: Document, repeat: Repeat, current: Repeat | undefined, validate: OverrideValidator): string | null {
  const definitionOf = (ref: string) => document.components.find((component) => component.id === ref)?.node;
  const issue = repeatIssue(repeat, definitionOf);
  if (issue) return issue.message;
  const colorIssue = paletteReferenceIssue(document, repeat.rows, current?.rows);
  if (colorIssue) return colorIssue;
  const component = document.components.find((item) => item.id === repeat.componentRef);
  for (const [index, row] of repeat.rows.entries()) {
    const variantIssue = variantSelectionIssue(component, rowVariant(repeat, row));
    if (variantIssue) return `${index + 1}行目: ${variantIssue}`;
  }
  for (const { row, name, target, override } of repeatCells<DocumentNode>(repeat, definitionOf)) {
    const [invalid] = validate(document, target, override);
    if (invalid) return `${row + 1}行目の ${name}: ${invalid.message}`;
  }
  return null;
}

/**
 * フレームの子の後に、コンポーネントを行の数だけ並べる。null で外す。
 * 新しく付けるとき、フレームが子を自由に置く形なら縦に並べる（すべての行が同じ場所に重なるため）。
 */
export function setRepeat(document: Document, id: string, repeat: Repeat | null, validate: OverrideValidator): Result.Result<Document, Error> {
  const frame = frameOf(document, id);
  if (Result.isFailure(frame)) return frame;
  if (repeat === null) return updateNode(document, id, () => withoutRepeat(frame.value));
  const issue = valueIssue(document, repeat, frame.value.repeat, validate);
  if (issue) return Result.fail(new Error(issue));
  const layoutMode = !frame.value.repeat && frame.value.layoutMode === "none" ? "vertical" : frame.value.layoutMode;
  return updateNode(document, id, () => ({ ...frame.value, layoutMode, repeat }));
}

/** 繰り返しを、行ごとの通常のインスタンスに変える。見た目は変わらない。 */
export function expandRepeat(document: Document, id: string): Result.Result<Document, Error> {
  const frame = frameOf(document, id);
  if (Result.isFailure(frame)) return frame;
  if (!frame.value.repeat) return Result.fail(new Error(`繰り返しがありません: ${id}`));
  const used = usedNodeIds(document);
  const rows = repeatedInstances(frame.value, document).map((instance) => copyTree(instance, used));
  return updateNode(document, id, () => ({ ...withoutRepeat(frame.value), children: [...frame.value.children, ...rows] }));
}
