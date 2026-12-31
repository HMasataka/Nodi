import { absoluteGeometry } from "@/document/geometry.ts";
import { createColorResolver } from "@/document/colorRef.ts";
import { createLayoutMeasure } from "@/rendering/textLayout.ts";
import { errorMessage } from "@/document/errors.ts";
import { exportableNotes } from "@/document/notes.ts";
import { paintNode } from "@/export/paintNode.ts";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { resolveDocumentLayout } from "@/document/layout.ts";
import { Result } from "@praha/byethrow";
import { applyAnimations, applyScrollAnimations } from "@/document/animation.ts";
import { browserEnvironment, type PngRenderEnvironment } from "@/export/renderEnvironment.ts";
import type { Document, FrameNode } from "@/document/types.ts";
import { findNode, inheritedTheme } from "@/document/commands/index.ts";
import { onPage, pageOf } from "@/document/pages.ts";

export interface PngRenderOptions {
  timeMs?: number;
  scrollProgress?: number;
}

/** 文書の中のフレームを PNG に描く。文書全体を解決してから取り出すため、親の並び・テーマ・変数は編集画面と同じになる。 */
export async function renderFramePng(document: Document, frameId: string, environment: PngRenderEnvironment = browserEnvironment, options: PngRenderOptions = {}): Promise<Result.Result<Blob, Error>> {
  try {
    const canvas = environment.createCanvas();
    const ctx = canvas.getContext("2d");
    if (!ctx) return Result.fail(new Error("PNG の描画領域を作成できません"));
    // 測る前に埋め込んだフォントを読み込み、編集画面と同じ字形・寸法で描く。
    if (document.fonts?.length && environment.loadFonts) {
      const loaded = await environment.loadFonts(document.fonts);
      if (Result.isFailure(loaded)) return loaded;
    }
    const resolved = resolveDocumentLayout(resolveDocumentInstances(document), { measure: createLayoutMeasure(ctx) });
    const frame = findNode(resolved, frameId);
    const bounds = absoluteGeometry(resolved, frameId);
    if (!frame || !bounds) return Result.fail(new Error(`要素が見つかりません: ${frameId}`));
    if (frame.type !== "frame") return Result.fail(new Error(`フレームではありません: ${frameId}`));
    canvas.width = Math.round(frame.width);
    canvas.height = Math.round(frame.height);
    const resolve = createColorResolver(document.palette).withTheme(inheritedTheme(resolved, frameId));
    // 指定した時刻（状態）のアニメーションを適用してから描画する。
    const timeMs = options.timeMs ?? 0;
    const animated = applyScrollAnimations(applyAnimations({ version: 1, children: [{ ...frame, x: 0, y: 0 }], palette: document.palette, spacing: [], components: [] }, timeMs, () => new Set(["load"])), options.scrollProgress ?? 0).children[0] as FrameNode;
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.clip();
    const painted = await paintNode(ctx, animated, environment, resolve);
    if (Result.isFailure(painted)) return painted;
    // メモはアニメーションしないので、解決した位置のまま最前面に描く。
    for (const note of exportableNotes(onPage(resolved, pageOf(document, frameId)!), bounds)) {
      const paintedNote = await paintNode(ctx, note, environment, resolve);
      if (Result.isFailure(paintedNote)) return paintedNote;
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return blob ? Result.succeed(blob) : Result.fail(new Error("PNG を生成できません"));
  } catch (error) {
    return Result.fail(new Error(`PNG を生成できません: ${errorMessage(error)}`));
  }
}
