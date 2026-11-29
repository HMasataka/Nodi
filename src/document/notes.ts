import { DEFAULT_TEXT_STYLE, type Document, type Geometry, NOTE_STYLE, type NoteNode, type TextNode } from "@/document/types.ts";

/** メモの本文を、決まった書体で描くテキストとして表す。測る・描く処理をテキストと共用するために使う。 */
export function noteText(note: NoteNode, width = note.width, height = note.height): TextNode {
  const inset = NOTE_STYLE.padding;
  return {
    ...note, type: "text", x: inset, y: inset, rotation: 0, opacity: 1, shadows: [], blur: 0, animations: [],
    width: Math.max(1, width - inset * 2), height: Math.max(1, height - inset * 2),
    widthConstraint: { mode: "fixed" }, heightConstraint: { mode: "fixed" },
    content: note.content,
    style: { ...DEFAULT_TEXT_STYLE, fontSize: NOTE_STYLE.fontSize, lineHeight: NOTE_STYLE.lineHeight, color: NOTE_STYLE.color },
  };
}

/** メモの本文の1行目。空ならメモの名前。レイヤーの一覧などで名前の代わりに出す。 */
export function noteLabel(note: Pick<NoteNode, "name" | "content">): string {
  return note.content.split("\n").find((line) => line.trim())?.trim() || note.name;
}

/**
 * PNG 書き出しに含めるメモのうち、`bounds`（書き出すフレームの文書基準の範囲）と重なるものを、
 * bounds の左上を原点にした位置にして返す。隠したメモと、含めない設定のメモは返さない。
 */
export function exportableNotes(document: Pick<Document, "children">, bounds: Geometry): NoteNode[] {
  return document.children.flatMap((node) => {
    if (node.type !== "note" || !node.exportable || !node.visible) return [];
    const overlaps = node.x < bounds.x + bounds.width && bounds.x < node.x + node.width && node.y < bounds.y + bounds.height && bounds.y < node.y + node.height;
    return overlaps ? [{ ...node, x: node.x - bounds.x, y: node.y - bounds.y }] : [];
  });
}
