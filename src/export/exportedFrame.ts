import { absoluteGeometry } from "@/document/geometry.ts";
import { createLayoutMeasure } from "@/rendering/textLayout.ts";
import { exportableNotes } from "@/document/notes.ts";
import type { RenderEnvironment } from "@/export/renderEnvironment.ts";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { resolveDocumentLayout } from "@/document/layout.ts";
import { Result } from "@praha/byethrow";
import { applyAnimations, applyScrollAnimations } from "@/document/animation.ts";
import { createColorResolver, type ThemedColorResolver } from "@/document/colorRef.ts";
import type { Document, FrameNode, NoteNode } from "@/document/types.ts";
import { findNode, inheritedTheme } from "@/document/commands/index.ts";
import { onPage, pageOf } from "@/document/pages.ts";

/** 書き出す時点。`timeMs` は読み込み時のアニメーション、`scrollProgress` はスクロール連動のアニメーションに使う。 */
export interface FrameMoment {
  timeMs?: number;
  scrollProgress?: number;
}

export interface ExportedFrame {
  /** 左上を原点に置いたフレーム。 */
  frame: FrameNode;
  /** フレームの上に重ねるメモ。アニメーションしないので、解決した位置のまま最前面に描く。 */
  notes: NoteNode[];
  /** 親から引き継いだテーマで色を解決する。 */
  resolve: ThemedColorResolver;
}

/** 書き出すフレームを、編集画面と同じ並び・色・大きさに解決して取り出す。`ctx` は文字の計測に使う。 */
export async function resolveExportedFrame(document: Document, frameId: string, ctx: CanvasRenderingContext2D, environment: RenderEnvironment, { timeMs = 0, scrollProgress = 0 }: FrameMoment): Promise<Result.Result<ExportedFrame, Error>> {
  // 測る前に埋め込んだフォントを読み込み、編集画面と同じ字形・寸法で描く。
  if (document.fonts?.length && environment.loadFonts) {
    const loaded = await environment.loadFonts(document.fonts);
    if (Result.isFailure(loaded)) return loaded;
  }
  // 文書全体を解決してから取り出すため、親の並び・テーマ・変数は編集画面と同じになる。
  const resolved = resolveDocumentLayout(resolveDocumentInstances(document), { measure: createLayoutMeasure(ctx) });
  const frame = findNode(resolved, frameId);
  const bounds = absoluteGeometry(resolved, frameId);
  if (!frame || !bounds) return Result.fail(new Error(`要素が見つかりません: ${frameId}`));
  if (frame.type !== "frame") return Result.fail(new Error(`フレームではありません: ${frameId}`));
  const placed: Document = { version: 1, children: [{ ...frame, x: 0, y: 0 }], palette: document.palette, spacing: [], components: [] };
  return Result.succeed({
    frame: applyScrollAnimations(applyAnimations(placed, timeMs, () => new Set(["load"])), scrollProgress).children[0] as FrameNode,
    notes: exportableNotes(onPage(resolved, pageOf(document, frameId)!), bounds),
    resolve: createColorResolver(document.palette).withTheme(inheritedTheme(resolved, frameId)),
  });
}
