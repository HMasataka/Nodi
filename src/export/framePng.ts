import type { Document } from "@/document/types.ts";
import { errorMessage } from "@/document/errors.ts";
import { paintNode } from "@/export/paintNode.ts";
import { Result } from "@praha/byethrow";
import { browserEnvironment, type RenderEnvironment } from "@/export/renderEnvironment.ts";
import { type FrameMoment, resolveExportedFrame } from "@/export/exportedFrame.ts";

/** 文書の中のフレームを PNG に描く。 */
export async function renderFramePng(document: Document, frameId: string, environment: RenderEnvironment = browserEnvironment, moment: FrameMoment = {}): Promise<Result.Result<Blob, Error>> {
  try {
    const canvas = environment.createCanvas();
    const ctx = canvas.getContext("2d");
    if (!ctx) return Result.fail(new Error("PNG の描画領域を作成できません"));
    const exported = await resolveExportedFrame(document, frameId, ctx, environment, moment);
    if (Result.isFailure(exported)) return exported;
    const { frame, notes, resolve } = exported.value;
    canvas.width = Math.round(frame.width);
    canvas.height = Math.round(frame.height);
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.clip();
    for (const node of [frame, ...notes]) {
      const painted = await paintNode(ctx, node, environment, resolve);
      if (Result.isFailure(painted)) return painted;
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return blob ? Result.succeed(blob) : Result.fail(new Error("PNG を生成できません"));
  } catch (error) {
    return Result.fail(new Error(`PNG を生成できません: ${errorMessage(error)}`));
  }
}
