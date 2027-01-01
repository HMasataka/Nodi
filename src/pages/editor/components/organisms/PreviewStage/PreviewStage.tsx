import { useEffect, useMemo, useState } from "react";

import { childNodes } from "@/document/childGroups.ts";
import { resolveForScreen } from "@/rendering/resolveForScreen.ts";
import type { Document, DocumentNode, FrameNode, InteractionAction } from "@/document/types.ts";
import { findNode, inheritedTheme } from "@/document/commands/index.ts";

import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { isComposingKey } from "@/pages/editor/composingKey.ts";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { splitPinned } from "@/document/pinned.ts";
import type { SwitchedVariants } from "@/document/instances.ts";
import { usePreviewAnimations } from "@/pages/editor/hooks/usePreviewAnimations.ts";
import { usePreviewVariants } from "@/pages/editor/hooks/usePreviewVariants.ts";

import { CanvasNode, type NodeInteraction } from "@/pages/editor/components/molecules/CanvasNode";

const noOp = () => {};
const previewInteraction: NodeInteraction = { onNodePointerDown: noOp, onResizePointerDown: noOp, onNodePointerMove: noOp, onNodePointerUp: noOp, onImageError: noOp };

// フレームを指定の幅にして自動レイアウトを解き直す。左上を原点に置き、プレビューの中で位置がずれないようにする。外側のフレームのテーマは引き継ぐ。
/** @internal */
export function resolvePreviewFrame(design: Document, frame: FrameNode, width: number, switched: SwitchedVariants = new Map()): FrameNode {
  const placed = { ...frame, x: 0, y: 0, rotation: 0, width, theme: frame.theme ?? inheritedTheme(design, frame.id) };
  return resolveForScreen({ ...design, children: [placed] }, switched).children[0] as FrameNode;
}

const PREVIEW_WIDTHS = [320, 390, 768, 1024, 1440] as const;
const WIDTH_OPTIONS = PREVIEW_WIDTHS.map((width) => ({ value: String(width), label: String(width) }));

type ScreenAction = Extract<InteractionAction, { type: "navigate" | "back" }>;

/** 要素 `id` と、その外側の要素を、外側から順に並べる。 */
function pathTo(node: DocumentNode, id: string): DocumentNode[] {
  if (node.id === id) return [node];
  for (const child of childNodes(node)) {
    const path = pathTo(child, id);
    if (path.length > 0) return [node, ...path];
  }
  return [];
}

// 今の画面。切り替えるたびに作り直し、先頭の位置と、アニメーション・コンポーネントの状態の最初から始める。
function PreviewScreen({ design, frame, width, height, onNavigate }: { design: Document; frame: FrameNode; width: number; height: number | null; onNavigate(action: ScreenAction): void }) {
  const variants = usePreviewVariants();
  const resolved = useMemo(() => resolvePreviewFrame(design, frame, width, variants.switched), [design, frame, width, variants.switched]);
  const [scrollProgress, setScrollProgress] = useState(0);
  const animations = usePreviewAnimations(resolved, height === null ? null : scrollProgress);
  const interaction: NodeInteraction = { ...previewInteraction,
    onNodeEnter: (id) => {
      animations.handlers.onNodeEnter(id);
      const action = pathTo(resolved, id).pop()?.interactions?.hover;
      if (action?.type === "variant") variants.hover(id, action);
    },
    onNodeLeave: (id) => {
      animations.handlers.onNodeLeave(id);
      if (id === resolved.id) variants.leaveAll(); else variants.leave(id);
    },
    // 押した要素から外側へたどり、最初に見つかった1つだけを起こす。
    onNodeClick: (id) => {
      const path = pathTo(resolved, id);
      animations.press(path.map((node) => node.id));
      const pressed = path.reverse().find((node) => node.interactions?.click && node.interactions.click.type !== "none");
      const action = pressed?.interactions?.click;
      if (!pressed || !action || action.type === "none") return;
      if (action.type === "variant") variants.click(pressed.id, action); else onNavigate(action);
    },
  };
  const { scrolled, pinned } = height === null ? { scrolled: animations.shown, pinned: null } : splitPinned(animations.shown, height);
  return <div className="preview-canvas">
    <div className="preview-artboard" style={{ width, height: height ?? resolved.height }}>
      <span className="preview-caption">{frame.name} · {Math.round(width)}{height === null ? "" : ` × ${Math.round(height)}`} px</span>
      <div className={height === null ? "preview-screen" : "preview-screen is-scrollable"} onScroll={({ currentTarget }) => {
        const distance = currentTarget.scrollHeight - currentTarget.clientHeight;
        setScrollProgress(distance > 0 ? currentTarget.scrollTop / distance : 0);
      }}>
        <div className="preview-content" style={{ height: resolved.height }}>
          <CanvasNode node={scrolled} selectedId={null} interaction={interaction} />
          {pinned && <div className="preview-pinned"><CanvasNode node={pinned} selectedId={null} interaction={interaction} /></div>}
        </div>
      </div>
    </div>
  </div>;
}

type PreviewStageProps = {
  design: Document;
  frame: FrameNode;
  onClose(): void;
  // Esc で閉じるか。上にダイアログを出している間は、Esc をダイアログに任せる。
  closeOnEscape?: boolean;
};

// プレビュー。選択中のフレームをキャンバスの中央に描き、編集の表示は出さない。上中央の × と Esc で編集に戻る。
export function PreviewStage({ design, frame, onClose, closeOnEscape = true }: PreviewStageProps) {
  // 見てきた画面。最後が今の画面で、見ている間に文書から消えた画面は飛ばす。
  const [visitedIds, setVisitedIds] = useState([frame.id]);
  const visited = visitedIds.map((id) => findNode(design, id)).filter((node): node is FrameNode => node?.type === "frame");
  const current = visited[visited.length - 1] ?? frame;
  // 幅を変えるまでは画面ごとの幅で描き、変えたら画面を切り替えてもその幅を保つ。
  const [chosenWidth, setWidth] = useState<number | null>(null);
  const width = chosenWidth ?? current.width;
  // 端末の画面の高さ。空欄（null）ならフレーム全体を出す。
  const [height, setHeight] = useState<number | null>(null);
  const navigate = (action: ScreenAction) => {
    const ids = visited.map(({ id }) => id);
    if (action.type === "navigate") setVisitedIds([...ids, action.frameId]);
    else if (ids.length > 1) setVisitedIds(ids.slice(0, -1));
  };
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
      <NumberField className="preview-height" label="高さ" min="1" range={{ above: 0 }} value={height} placeholder="全体" onCommit={setHeight} onClear={() => setHeight(null)} />
      <span className="preview-bar-divider" aria-hidden="true" />
      <IconButton icon="close" label="プレビューを閉じる" onClick={onClose} />
    </div>
    <PreviewScreen key={`${visited.length}:${current.id}`} design={design} frame={current} width={width} height={height} onNavigate={navigate} />
  </section>;
}
