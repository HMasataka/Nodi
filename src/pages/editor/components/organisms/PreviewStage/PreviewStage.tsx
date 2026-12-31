import { useEffect, useMemo, useState } from "react";

import { inheritedTheme } from "@/document/commands/index.ts";
import { resolveForScreen } from "@/rendering/resolveForScreen.ts";
import type { Document, DocumentNode, FrameNode } from "@/document/types.ts";

import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { isComposingKey } from "@/pages/editor/composingKey.ts";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { usePreviewAnimations } from "@/pages/editor/hooks/usePreviewAnimations.ts";

import { CanvasNode, type NodeInteraction } from "@/pages/editor/components/molecules/CanvasNode";

const noOp = () => {};
const previewInteraction: NodeInteraction = { onNodePointerDown: noOp, onResizePointerDown: noOp, onNodePointerMove: noOp, onNodePointerUp: noOp, onImageError: noOp };

// 同じコンポーネントのインスタンスが並ぶと中の要素の ID が重なるので、外側の ID を付けて、どれを操作したか分かるようにする。
function withPathIds<N extends DocumentNode>(node: N, outer = ""): N {
  const id = `${outer}${node.id}`;
  return node.type === "frame" ? { ...node, id, children: node.children.map((child) => withPathIds(child, `${id}/`)) } : { ...node, id };
}

// フレームを指定の幅にして自動レイアウトを解き直す。左上を原点に置き、プレビューの中で位置がずれないようにする。外側のフレームのテーマは引き継ぐ。
export function resolvePreviewFrame(design: Document, frame: FrameNode, width: number): FrameNode {
  const placed = { ...frame, x: 0, y: 0, rotation: 0, width, theme: frame.theme ?? inheritedTheme(design, frame.id) };
  return withPathIds(resolveForScreen({ ...design, children: [placed] }).children[0] as FrameNode);
}

const PREVIEW_WIDTHS = [320, 390, 768, 1024, 1440] as const;
const WIDTH_OPTIONS = PREVIEW_WIDTHS.map((width) => ({ value: String(width), label: String(width) }));

type PreviewStageProps = {
  design: Document;
  frame: FrameNode;
  onClose(): void;
  // Esc で閉じるか。上にダイアログを出している間は、Esc をダイアログに任せる。
  closeOnEscape?: boolean;
};

// プレビュー。選択中のフレームをキャンバスの中央に描き、編集の表示は出さない。上中央の × と Esc で編集に戻る。
export function PreviewStage({ design, frame, onClose, closeOnEscape = true }: PreviewStageProps) {
  const [width, setWidth] = useState(frame.width);
  const resolved = useMemo(() => resolvePreviewFrame(design, frame, width), [design, frame, width]);
  const { shown, handlers } = usePreviewAnimations(resolved);
  useEffect(() => {
    if (!closeOnEscape) return;
    // Esc は、メニューや入力欄が使わなかったときに、選択の解除（window で受けるショートカット）より先に受け、プレビューを閉じるだけにする。
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || isComposingKey(event)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, closeOnEscape]);
  return <section className="preview-mode" aria-label="プレビュー">
    {/* 幅の切り換えは上中央に浮かべ、プリセットか入力欄で描く幅を変える。プリセット以外の幅のときは、どれも選ばない。 */}
    <div className="canvas-chip preview-bar">
      <Segmented label="プレビューの幅" className="preview-widths" value={String(width)} options={WIDTH_OPTIONS} onChange={(value) => setWidth(Number(value))} />
      <NumberField className="preview-width" label="幅" min="1" range={{ above: 0 }} value={width} onCommit={setWidth} />
      <span className="preview-bar-divider" aria-hidden="true" />
      <IconButton icon="close" label="プレビューを閉じる" onClick={onClose} />
    </div>
    <div className="preview-canvas">
      <div className="preview-artboard" style={{ width, height: resolved.height }}>
        <span className="preview-caption">{frame.name} · {Math.round(width)} px</span>
        <CanvasNode node={shown} selectedId={null} interaction={{ ...previewInteraction, ...handlers }} />
      </div>
    </div>
  </section>;
}
