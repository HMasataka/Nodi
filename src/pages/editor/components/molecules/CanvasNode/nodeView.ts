import type { PointerEvent } from "react";

import type { PathPointPart } from "@/document/pathEdit.ts";
import type { ResizeCorner } from "@/pages/editor/geometry";
import type { DocumentNode, PathNode } from "@/document/types";

export interface NodeInteraction {
  onNodePointerDown(event: PointerEvent<HTMLElement>, node: DocumentNode): void;
  onResizePointerDown(event: PointerEvent<HTMLSpanElement>, node: DocumentNode, corner: ResizeCorner): void;
  onNodePointerMove(event: PointerEvent<HTMLElement>): void;
  onNodePointerUp(pointerId: number): void;
  onImageError(id: string): void;
  onNodeEnter?(id: string): void;
  onNodeLeave?(id: string): void;
  onNodeClick?(id: string): void;
  onPathPointPointerDown?(event: PointerEvent<SVGElement>, node: PathNode, index: number, part: PathPointPart): void;
  onPathPointPointerMove?(event: PointerEvent<SVGElement>): void;
  onPathPointPointerUp?(pointerId: number): void;
  onPathPointPointerCancel?(): void;
  // 選んでいるパスの点。点を選ぶと、その点だけを紫で塗り、その点のハンドルだけを出す。
  selectedPathPoint?: { nodeId: string; index: number } | null;
}

export interface CanvasNodeProps {
  node: DocumentNode;
  selectedId: string | null;
  selectedIds?: string[];
  interaction: NodeInteraction;
  zoom?: number;
}

/** 種類 `N` の要素を描く部品が受け取る値。 */
export type NodeViewProps<N extends DocumentNode> = Omit<CanvasNodeProps, "node" | "selectedIds" | "zoom"> & { node: N; selectedIds: string[]; zoom: number };
